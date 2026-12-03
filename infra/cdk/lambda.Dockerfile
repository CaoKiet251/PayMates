FROM --platform=$BUILDPLATFORM public.ecr.aws/lambda/nodejs:24 AS build

ARG TARGETARCH
WORKDIR ${LAMBDA_TASK_ROOT}
COPY package.json package-lock.json tsconfig.base.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/vietqr packages/vietqr
RUN npm ci --workspace @paymates/api --include-workspace-root=false --ignore-scripts --no-audit --no-fund

COPY apps/api/tsconfig*.json apps/api/prisma7.config.ts apps/api/
COPY apps/api/prisma apps/api/prisma
COPY apps/api/src apps/api/src
RUN npm run build --workspace @paymates/api \
  && if [ "$TARGETARCH" = arm64 ]; then \
    PRISMA_CLI_BINARY_TARGETS=linux-arm64-openssl-3.0.x node node_modules/@prisma/engines/scripts/postinstall.js \
    && test -x node_modules/@prisma/engines/schema-engine-linux-arm64-openssl-3.0.x; \
  fi

ADD https://truststore.pki.rds.amazonaws.com/ap-southeast-1/ap-southeast-1-bundle.pem /tmp/rds-bundle.pem
# Prisma's schema engine loads a single certificate from sslcert.
RUN node -e 'const fs = require("node:fs"); const { X509Certificate } = require("node:crypto"); \
  const certificates = fs.readFileSync("/tmp/rds-bundle.pem", "utf8").match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g); \
  const ca = certificates.map(pem => new X509Certificate(pem)).find(cert => cert.subject.includes("CN=Amazon RDS ap-southeast-1 Root CA RSA2048 G1")); \
  if (!ca) throw new Error("RDS root CA not found"); fs.writeFileSync("rds-ca.pem", ca.toString());'

FROM public.ecr.aws/lambda/nodejs:24
WORKDIR ${LAMBDA_TASK_ROOT}
COPY --from=build /var/task/ ./

CMD ["apps/api/dist/lambda.handler"]
