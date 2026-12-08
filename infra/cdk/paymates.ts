import { isIPv4 } from "node:net";
import {
  App, ArnFormat, CfnOutput, CfnParameter, CustomResource, Duration, Fn, RemovalPolicy, SecretValue,
  Stack, aws_amplify as amplify, aws_apigateway as apigateway, aws_ec2 as ec2,
  aws_ecr_assets as ecr, aws_iam as iam, aws_lambda as lambda, aws_logs as logs,
  aws_lambda_event_sources as eventSources, aws_sqs as sqs,
  aws_rds as rds, aws_s3 as s3, aws_secretsmanager as secretsmanager, custom_resources as cr
} from "aws-cdk-lib";

const app = new App();
const allowedCidr: string | undefined = app.node.tryGetContext("allowedCidr");
const [ip, prefix, extra] = (allowedCidr ?? "").split("/");
if (!allowedCidr || !ip || !isIPv4(ip) || !prefix || !/^(2[4-9]|3[0-2])$/.test(prefix) || extra !== undefined) {
  throw new Error("Set -c allowedCidr=<public IPv4>/32 for manual Zalo linking. Prefixes /24 through /32 are supported.");
}

const branchName: string = app.node.tryGetContext("githubBranch") ?? "aws";
if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(branchName)) {
  throw new Error("githubBranch must be a lowercase DNS label, such as main or preview.");
}
const repository: string = app.node.tryGetContext("githubRepository") ?? "https://github.com/CaoKiet251/PayMates";
const stack = new Stack(app, "PayMates", {
  env: { region: "ap-southeast-1" }
});

const githubSecret = new CfnParameter(stack, "GitHubTokenSecretName", {
  type: "String",
  default: "paymates/github-token",
  noEcho: true,
  description: "Name of an existing Secrets Manager secret containing the raw GitHub PAT"
});

const vpc = new ec2.Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  createInternetGateway: false,
  subnetConfiguration: [
    { name: "Application", subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
    { name: "Database", subnetType: ec2.SubnetType.PRIVATE_ISOLATED }
  ]
});

const applicationSubnets = { subnetGroupName: "Application" };
const functionSg = new ec2.SecurityGroup(stack, "LambdaSecurityGroup", { vpc, allowAllOutbound: false });
const databaseSg = new ec2.SecurityGroup(stack, "DatabaseSecurityGroup", { vpc, allowAllOutbound: false });
const endpointsSg = new ec2.SecurityGroup(stack, "EndpointsSecurityGroup", { vpc, allowAllOutbound: false });
functionSg.connections.allowTo(databaseSg, ec2.Port.tcp(5432));
functionSg.connections.allowTo(endpointsSg, ec2.Port.tcp(443));
functionSg.addEgressRule(ec2.Peer.anyIpv6(), ec2.Port.tcp(443), "Outbound HTTPS to AWS dual-stack APIs");

const vpcIpv6 = new ec2.CfnVPCCidrBlock(stack, "VpcIpv6", {
  vpcId: vpc.vpcId, amazonProvidedIpv6CidrBlock: true,
});
const ipv6Gateway = new ec2.CfnEgressOnlyInternetGateway(stack, "Ipv6Outbound", { vpcId: vpc.vpcId });
const appSubnets = vpc.selectSubnets(applicationSubnets).subnets;
const appIpv6Cidrs = Fn.cidr(Fn.select(0, vpc.vpcIpv6CidrBlocks), appSubnets.length, "64");
const ipv6Routes = appSubnets.map((subnet, index) => {
  // Associate IPv6 with the existing subnet so its IPv4 network stays in place.
  const cidr = new ec2.CfnSubnetCidrBlock(stack, `ApplicationIpv6${index + 1}`, {
    subnetId: subnet.subnetId, ipv6CidrBlock: Fn.select(index, appIpv6Cidrs),
  });
  cidr.addResourceDependency(vpcIpv6);
  const route = new ec2.CfnRoute(stack, `ApplicationIpv6Outbound${index + 1}`, {
    routeTableId: subnet.routeTable.routeTableId,
    destinationIpv6CidrBlock: "::/0",
    egressOnlyInternetGatewayId: ipv6Gateway.ref,
  });
  route.addResourceDependency(cidr);
  return route;
});

const endpointOptions = { subnets: applicationSubnets, securityGroups: [endpointsSg], open: false, privateDnsEnabled: true };
const secretsEndpoint = vpc.addInterfaceEndpoint("SecretsManagerEndpoint", {
  ...endpointOptions, service: ec2.InterfaceVpcEndpointAwsService.SECRETS_MANAGER
});
const invokeEndpoint = vpc.addInterfaceEndpoint("LambdaEndpoint", {
  ...endpointOptions, service: ec2.InterfaceVpcEndpointAwsService.LAMBDA
});

const queueEndpoint = vpc.addInterfaceEndpoint("SqsEndpoint", { ...endpointOptions, service: ec2.InterfaceVpcEndpointAwsService.SQS });
const documentsEndpoint = vpc.addGatewayEndpoint("DocumentsS3Endpoint", { service: ec2.GatewayVpcEndpointAwsService.S3, subnets: [applicationSubnets] });
functionSg.addEgressRule(ec2.Peer.anyIpv4(), ec2.Port.tcp(443), "HTTPS to AWS services routed by isolated subnets");

const databaseName = "paymates";
const databaseSecret = new rds.DatabaseSecret(stack, "DatabaseCredentials", { username: "paymates_admin" });
databaseSecret.applyRemovalPolicy(RemovalPolicy.RETAIN);
const database = new rds.DatabaseCluster(stack, "Database", {
  engine: rds.DatabaseClusterEngine.auroraPostgres({ version: rds.AuroraPostgresEngineVersion.VER_17_9 }),
  writer: rds.ClusterInstance.serverlessV2("Writer", {
    publiclyAccessible: false,
    caCertificate: rds.CaCertificate.RDS_CA_RSA2048_G1
  }),
  serverlessV2MinCapacity: 0,
  serverlessV2MaxCapacity: 2,
  serverlessV2AutoPauseDuration: Duration.minutes(10),
  credentials: rds.Credentials.fromSecret(databaseSecret),
  defaultDatabaseName: databaseName,
  storageEncrypted: true,
  backup: { retention: Duration.days(7) },
  removalPolicy: RemovalPolicy.SNAPSHOT,
  vpc,
  vpcSubnets: { subnetGroupName: "Database" },
  securityGroups: [databaseSg]
});

const integrationsSecret = new secretsmanager.Secret(stack, "IntegrationsSecret", {
  secretStringValue: SecretValue.unsafePlainText("{}")
});
if (app.node.tryGetContext("registerZaloWebhook") === "true") {
  const deployRoleArn = stack.formatArn({
    service: "iam", region: "", resource: "role", resourceName: "PayMatesGitHubDeploy", arnFormat: ArnFormat.SLASH_RESOURCE_NAME
  });
  new secretsmanager.CfnResourcePolicy(stack, "ZaloWebhookRegistrationAccess", {
    secretId: integrationsSecret.secretArn,
    blockPublicPolicy: true,
    resourcePolicy: new iam.PolicyDocument({ statements: [new iam.PolicyStatement({
      principals: [new iam.ArnPrincipal(deployRoleArn)],
      actions: ["secretsmanager:GetSecretValue"],
      resources: [integrationsSecret.secretArn],
    })] }).toJSON(),
  });
}
const documents = new s3.Bucket(stack, "Documents", {
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  encryption: s3.BucketEncryption.S3_MANAGED,
  enforceSSL: true,
  versioned: true,
  removalPolicy: RemovalPolicy.RETAIN
});

documents.addLifecycleRule({
  prefix: "payment-qr/",
  expiration: Duration.days(1),
  noncurrentVersionExpiration: Duration.days(1),
});

const amplifyRole = new iam.Role(stack, "AmplifyServiceRole", {
  assumedBy: new iam.ServicePrincipal("amplify.amazonaws.com", {
    conditions: { StringEquals: { "aws:SourceAccount": stack.account } }
  }),
  inlinePolicies: {
    Logs: new iam.PolicyDocument({ statements: [
      new iam.PolicyStatement({ actions: ["logs:DescribeLogGroups"], resources: ["*"] }),
      new iam.PolicyStatement({
        actions: ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
        resources: [stack.formatArn({ service: "logs", resource: "log-group", resourceName: "/aws/amplify/*", arnFormat: ArnFormat.COLON_RESOURCE_NAME })]
      })
    ] })
  }
});
const hosting = new amplify.CfnApp(stack, "Web", {
  name: "paymates",
  platform: "WEB_COMPUTE",
  repository,
  accessToken: SecretValue.secretsManager(githubSecret.valueAsString).unsafeUnwrap(),
  iamServiceRole: amplifyRole.roleArn,
  environmentVariables: [{ name: "AMPLIFY_MONOREPO_APP_ROOT", value: "apps/web" }]
});
const webUrl = `https://${branchName}.${hosting.attrDefaultDomain}`;

const image = new ecr.DockerImageAsset(stack, "LambdaImage", {
  directory: process.cwd(),
  file: "infra/cdk/lambda.Dockerfile",
  platform: ecr.Platform.LINUX_ARM64,
  exclude: [".git", ".github", ".aws", ".agents", ".codex", ".env", ".env.*", "**/.env", "**/.env.*", "cdk.out",
    "UI_ex", "apps/web", "document", "scripts", "infra/localstack", "infra/cdk/*.ts", "infra/cdk/tsconfig.json", "infra/cdk/github-actions.yml",
    "apps/api/src/generated", "amplify.yml", "README.md", "compose.yaml", "cdk.json"]
});
const lambdaEnvironment = {
  NODE_ENV: "production",
  DATABASE_NAME: databaseName,
  DATABASE_HOST: database.clusterEndpoint.hostname,
  DATABASE_PORT: database.clusterEndpoint.port.toString(),
  DATABASE_SECRET_ARN: databaseSecret.secretArn
};
const lambdaNetwork = {
  vpc,
  vpcSubnets: applicationSubnets,
  ipv6AllowedForDualStack: true,
  securityGroups: [functionSg],
  architecture: lambda.Architecture.ARM_64
};

const migrateFn = new lambda.DockerImageFunction(stack, "Migrate", {
  ...lambdaNetwork,
  code: lambda.DockerImageCode.fromEcr(image.repository, {
    tagOrDigest: image.imageTag,
    cmd: ["apps/api/dist/migrate.handler"]
  }),
  environment: {
    ...lambdaEnvironment,
    PRISMA_SCHEMA_ENGINE_BINARY: "/var/task/node_modules/@prisma/engines/schema-engine-linux-arm64-openssl-3.0.x"
  },
  memorySize: 1024,
  timeout: Duration.minutes(5),
  logGroup: new logs.LogGroup(stack, "MigrationLogs", { retention: logs.RetentionDays.ONE_MONTH })
});
migrateFn.node.addDependency(...ipv6Routes);
const provider = new cr.Provider(stack, "MigrationProvider", {
  onEventHandler: migrateFn,
  logGroup: new logs.LogGroup(stack, "MigrationProviderLogs", { retention: logs.RetentionDays.ONE_MONTH })
});
const migration = new CustomResource(stack, "RunMigrations", {
  serviceToken: provider.serviceToken,
  resourceType: "Custom::PayMatesPrismaMigrate",
  properties: { ImageTag: image.imageTag, DatabaseEndpoint: database.clusterEndpoint.hostname }
});
migration.node.addDependency(database, databaseSg, functionSg, endpointsSg, secretsEndpoint, migrateFn);
databaseSecret.grantRead(migrateFn).applyBefore(migration);

const integrationFn = new lambda.DockerImageFunction(stack, "IntegrationEgress", {
  architecture: lambda.Architecture.ARM_64,
  code: lambda.DockerImageCode.fromEcr(image.repository, {
    tagOrDigest: image.imageTag,
    cmd: ["apps/api/dist/integrations/transport.handler"]
  }),
  memorySize: 512,
  timeout: Duration.seconds(23),
  logGroup: new logs.LogGroup(stack, "IntegrationLogs", { retention: logs.RetentionDays.ONE_MONTH })
});

const reminderDeadLetters = new sqs.Queue(stack, "PersonalReminderDeadLetters", { retentionPeriod: Duration.days(14) });
const reminderQueue = new sqs.Queue(stack, "PersonalReminderQueue", {
  visibilityTimeout: Duration.minutes(12),
  deadLetterQueue: { queue: reminderDeadLetters, maxReceiveCount: 4 },
});
const applicationIntegrationEnvironment = {
  ...lambdaEnvironment,
  API_WEB_ORIGIN: webUrl,
  DATABASE_POOL_MAX: "2",
  INTEGRATION_FUNCTION_NAME: integrationFn.functionName,
  INTEGRATIONS_SECRET_ARN: integrationsSecret.secretArn,
  RECEIPT_IMAGE_BUCKET: documents.bucketName,
  PAYMATES_PERSONAL_REMINDER_QUEUE: reminderQueue.queueUrl,
};

const apiFn = new lambda.DockerImageFunction(stack, "Api", {
  ...lambdaNetwork,
  code: lambda.DockerImageCode.fromEcr(image.repository, { tagOrDigest: image.imageTag }),
  environment: applicationIntegrationEnvironment,
  memorySize: 1024,
  timeout: Duration.seconds(29),
  reservedConcurrentExecutions: 10,
  logGroup: new logs.LogGroup(stack, "ApiLogs", { retention: logs.RetentionDays.ONE_MONTH })
});
databaseSecret.grantRead(apiFn);
integrationsSecret.grantRead(apiFn);
integrationFn.grantInvoke(apiFn);
apiFn.node.addDependency(migration, invokeEndpoint, queueEndpoint, documentsEndpoint, ...ipv6Routes);
documents.grantReadWrite(apiFn, "receipts/*");
reminderQueue.grantSendMessages(apiFn);

const jobsFn = new lambda.DockerImageFunction(stack, "PayMatesJobs", {
  ...lambdaNetwork,
  code: lambda.DockerImageCode.fromEcr(image.repository, {
    tagOrDigest: image.imageTag, cmd: ["apps/api/dist/lambda.jobsHandler"],
  }),
  environment: applicationIntegrationEnvironment,
  timeout: Duration.minutes(2),
  memorySize: 512,
  reservedConcurrentExecutions: 3,
  logGroup: new logs.LogGroup(stack, "JobsLogs", { retention: logs.RetentionDays.ONE_MONTH }),
});
databaseSecret.grantRead(jobsFn);
integrationsSecret.grantRead(jobsFn);
integrationFn.grantInvoke(jobsFn);
documents.grantReadWrite(jobsFn, "receipts/*");
documents.grantReadWrite(jobsFn, "payment-qr/*");
jobsFn.addEventSource(new eventSources.SqsEventSource(reminderQueue, {
  batchSize: 1, maxConcurrency: 2, reportBatchItemFailures: true,
}));
jobsFn.node.addDependency(migration, invokeEndpoint, queueEndpoint, documentsEndpoint, ...ipv6Routes);
apiFn.node.addDependency(jobsFn);

const api = new apigateway.LambdaRestApi(stack, "Gateway", {
  handler: apiFn,
  integrationOptions: { allowTestInvoke: false },
  endpointConfiguration: { types: [apigateway.EndpointType.REGIONAL], ipAddressType: apigateway.IpAddressType.DUAL_STACK },
  binaryMediaTypes: ["multipart/form-data"],
  policy: new iam.PolicyDocument({ statements: [
    new iam.PolicyStatement({
      actions: ["execute-api:Invoke"], principals: [new iam.AnyPrincipal()], resources: ["execute-api:/*"]
    }),
    new iam.PolicyStatement({
      effect: iam.Effect.DENY,
      actions: ["execute-api:Invoke"], principals: [new iam.AnyPrincipal()],
      resources: ["execute-api:/preview/POST/api/v1/zalo/link"],
      conditions: { NotIpAddress: { "aws:SourceIp": allowedCidr } }
    })
  ] }),
  deployOptions: { stageName: "preview", throttlingRateLimit: 20, throttlingBurstLimit: 40 }
});
// Finish deploying the authenticated backend before opening the gateway to all networks.
(api.node.defaultChild as apigateway.CfnRestApi).node.addDependency(apiFn);
api.latestDeployment?.addToLogicalId({ publicPreview: true, allowedCidr, publicZaloWebhook: true });
const branch = new amplify.CfnBranch(stack, "WebBranch", {
  appId: hosting.attrAppId,
  branchName,
  framework: "Next.js - SSR",
  stage: "PRODUCTION",
  enableAutoBuild: false,
  environmentVariables: [
    { name: "NEXT_PUBLIC_API_BASE_URL", value: api.url },
    { name: "NEXT_PUBLIC_WEB_BASE_URL", value: webUrl }
  ]
});

new CfnOutput(stack, "AmplifyAppId", { value: hosting.attrAppId });
new CfnOutput(stack, "AmplifyBranch", { value: branch.branchName });
new CfnOutput(stack, "WebUrl", { value: webUrl });
new CfnOutput(stack, "ZaloWebhookUrl", { value: `${webUrl}/api/v1/zalo/webhook` });
new CfnOutput(stack, "ApiUrl", { value: api.url });
new CfnOutput(stack, "ApiFunctionName", { value: apiFn.functionName });
new CfnOutput(stack, "IntegrationsSecretArn", { value: integrationsSecret.secretArn });
new CfnOutput(stack, "DocumentsBucketName", { value: documents.bucketName });
