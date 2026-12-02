# PayMates

Khung monorepo TypeScript cho PayMates gồm frontend Next.js, backend Hono và PostgreSQL/Prisma. Repository ban đầu chưa có mã nguồn; `document/openapi.yaml` và ERD được giữ nguyên làm nguồn tham chiếu cho hợp đồng nghiệp vụ.

## Stack

- `apps/web`: Next.js 15, App Router, React 19, TypeScript, Tailwind CSS 4.
- `apps/api`: Hono 4 trên Node.js 24, Zod OpenAPI, Prisma Client/Migrate 7.10.1.
- PostgreSQL 17 local qua Docker Compose.
- npm workspaces với một `package-lock.json` ở gốc.

Prisma 7 được khóa ở `7.10.1`. Prisma 7 yêu cầu driver adapter PostgreSQL, vì vậy API dùng `@prisma/adapter-pg`; `prisma7.config.ts` giữ URL kết nối và đường dẫn migration tách khỏi `schema.prisma`.

## Chạy local

Yêu cầu Node.js 24.11+ và Docker Desktop nếu muốn dùng PostgreSQL bằng Compose.

```powershell
Copy-Item .env.example .env
npm install
npm run prisma:generate
```

Khởi động riêng PostgreSQL rồi áp dụng migration phát triển:

```powershell
docker compose up -d postgres
npm run db:migrate:dev
npm run dev
```

Mở `http://localhost:3000`. Trang frontend gọi `/api/v1/readyz` cùng origin; Next.js chuyển tiếp request server-side tới `http://localhost:3001` khi chạy local. API trực tiếp ở `http://localhost:3001`.

Các endpoint kiểm tra:

```powershell
Invoke-RestMethod http://localhost:3001/api/v1/healthz
Invoke-RestMethod http://localhost:3001/api/v1/readyz
Invoke-RestMethod http://localhost:3000/api/v1/readyz
```

`healthz` trả `200` khi process API đang chạy. `readyz` chạy `SELECT 1` qua Prisma; trả `200` khi PostgreSQL sẵn sàng và `503` khi database chưa kết nối được.

## Chạy toàn bộ bằng Docker Compose

```powershell
Copy-Item .env.example .env
docker compose up --build
```

Các service chính:

1. `postgres` chạy PostgreSQL 17 và volume `paymates-postgres-data`.
2. `migrate` chờ healthcheck của PostgreSQL rồi chạy `prisma migrate deploy` một lần.
3. `api` chỉ khởi động sau khi `migrate` kết thúc thành công.
4. `web` chỉ khởi động sau khi API healthy. Trong container, Next.js dùng `http://api:3001`; trình duyệt chỉ thấy `http://localhost:3000`.

URL nghiệm thu sau khi Compose sẵn sàng:

- Frontend: `http://localhost:3000`
- Backend: `http://localhost:3001`
- Health: `http://localhost:3001/api/v1/healthz`
- Readiness: `http://localhost:3001/api/v1/readyz`
- Foundation OpenAPI: `http://localhost:3001/api/v1/openapi.json`

Để dừng service nhưng giữ dữ liệu PostgreSQL:

```powershell
docker compose down
```

Muốn xóa cả volume dữ liệu local, dùng `docker compose down -v` khi thực sự cần reset database.

## Migration và Prisma

Schema Prisma nằm tại `apps/api/prisma/schema.prisma`. Migration đầu tiên dùng các entity nền tảng từ ERD: `person`, `saved_group`, `group_member`, `activity`, `activity_member`, `auth_session` và `terms_acceptance`.

Trong phát triển, khi thay đổi schema:

```powershell
npm run db:migrate:dev
npm run prisma:generate
```

Lệnh `migrate:dev` tạo migration mới và dùng database local từ `DATABASE_URL`. Khi triển khai CI/Compose, chỉ áp dụng migration đã commit:

```powershell
npm run db:migrate:deploy
```

Compose không chạy `migrate dev`; service `migrate` chạy `migrate deploy` sau healthcheck PostgreSQL. Vì vậy API không thể chạy trước khi schema đã được áp dụng.

## LocalStack tùy chọn

Luồng web → API → PostgreSQL không phụ thuộc LocalStack. Khi cần mô phỏng S3 và Secrets Manager:

```powershell
docker compose --profile aws up --build
```

LocalStack lắng nghe tại `http://localhost:4566`, tạo bucket private `paymates-documents` và secret mẫu `paymates/local` bằng `infra/localstack/init-aws.sh`.

## Triển khai AWS

Stack CDK v2 ở `infra/cdk/paymates.ts` mô tả PayMates tại Singapore (`ap-southeast-1`). Amplify Hosting build Next.js SSR từ GitHub. Trình duyệt gọi API Gateway REST trực tiếp, và Gateway chuyển request cho Hono trên Lambda Node.js 24 ARM64. Aurora PostgreSQL 17 Serverless v2 có một writer, backup 7 ngày và tự giảm về 0 ACU sau 10 phút không có kết nối. Khi hoạt động, Aurora có thể tăng đến 2 ACU.

VPC chỉ có subnet cô lập trải trên hai Availability Zone. Lambda API và Lambda migration kết nối Aurora qua TLS và đọc Secrets Manager qua PrivateLink. Lambda migration chạy `prisma migrate deploy` trước khi CloudFormation cập nhật API. API gọi Lambda tích hợp qua PrivateLink để gửi request OpenAI hoặc Zalo. Lambda tích hợp chạy ngoài VPC, chỉ nhận invocation có quyền IAM và chỉ chuyển tiếp tới các endpoint đã định sẵn. VPC có 0 NAT Gateway và 0 Internet Gateway. [Lambda PrivateLink](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-endpoints.html)

Trang preview hỗ trợ đăng ký và đăng nhập từ mọi mạng qua IPv4 hoặc IPv6. API kiểm tra phiên đăng nhập và quyền đối với dữ liệu workspace. Liên kết quyết toán vẫn xem được qua URL chia sẻ. Dùng dữ liệu thử nghiệm trong môi trường preview. Luồng Next.js rewrite cùng origin vẫn dùng khi chạy local và Docker Compose.

### In cấu hình để duyệt

Chạy ở thư mục gốc. IP `203.0.113.10` là địa chỉ ví dụ dùng khi duyệt template. `synth` chỉ sinh CloudFormation cục bộ và lưu JSON ở `cdk.out/PayMates.template.json`.

```bash
npm ci
npx cdk synth --no-lookups -c allowedCidr=203.0.113.10/32
```

### Chuẩn bị sau khi duyệt

1. Dùng Node.js 24.11+, AWS CLI v2 và Docker có BuildKit. Chọn tài khoản AWS để triển khai, rồi kiểm tra bằng `aws sts get-caller-identity`.
2. Đưa mã nguồn cần triển khai, gồm `amplify.yml`, lên nhánh `aws` trên GitHub. Đây là nhánh triển khai chính trong Amplify. Có thể chọn nhánh khác bằng `-c githubBranch=preview` và chọn fork bằng `-c githubRepository=https://github.com/OWNER/PayMates`.
3. Cài [AWS Amplify GitHub App cho Singapore](https://github.com/apps/aws-amplify-ap-southeast-1/installations/new) cho repository. Tạo GitHub PAT với quyền `admin:repo_hook` theo [hướng dẫn Amplify](https://docs.aws.amazon.com/amplify/latest/userguide/setting-up-GitHub-access.html#github-app-cloudformation-cli-sdk). Lưu PAT dạng plaintext trong Secrets Manager tại `ap-southeast-1`, tên `paymates/github-token`. Nếu dùng tên khác, truyền `--parameters GitHubTokenSecretName=<tên-secret>` khi deploy. CloudFormation đọc PAT từ secret khi tạo app.

### Tạo hạ tầng

Chạy ở thư mục gốc bằng Bash. Thay `203.0.113.10` bằng IPv4 public của mạng dùng để thiết lập liên kết Zalo thủ công qua `POST /api/v1/zalo/link`. Route `POST /api/v1/zalo/webhook` nhận callback từ Zalo và xác thực bằng `ZALO_WEBHOOK_SECRET`.

```bash
export AWS_REGION=ap-southeast-1
export AWS_DEFAULT_REGION="$AWS_REGION"
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
PREVIEW_CIDR=203.0.113.10/32

npm ci
npx cdk bootstrap "aws://$ACCOUNT_ID/$AWS_REGION"
npx cdk synth -c allowedCidr="$PREVIEW_CIDR" --quiet
BUILDX_NO_DEFAULT_ATTESTATIONS=1 npx cdk deploy -c allowedCidr="$PREVIEW_CIDR" \
  --outputs-file cdk.out/outputs.json
```

Bootstrap chạy một lần cho mỗi tài khoản và vùng. Nếu nhánh chưa có build sau lần deploy đầu tiên, khởi chạy build `RELEASE`:

```bash
AMPLIFY_APP_ID=$(node -p "require('./cdk.out/outputs.json').PayMates.AmplifyAppId")
AMPLIFY_BRANCH=$(node -p "require('./cdk.out/outputs.json').PayMates.AmplifyBranch")
aws amplify start-job --app-id "$AMPLIFY_APP_ID" --branch-name "$AMPLIFY_BRANCH" --job-type RELEASE
```

Sau khi Amplify báo thành công, mở `WebUrl` từ `cdk.out/outputs.json`. Kiểm tra hai endpoint từ một mạng khác, chẳng hạn LTE:

```bash
API_URL=$(node -p "require('./cdk.out/outputs.json').PayMates.ApiUrl")
curl -fsS "${API_URL%/}/api/v1/healthz"
curl -fsS "${API_URL%/}/api/v1/readyz"
```

`readyz` kiểm tra kết nối PostgreSQL qua Prisma. Sau khi Aurora tạm dừng, lượt kết nối đầu tiên thường mất khoảng 15 giây. Sau hơn 24 giờ rảnh, có thể cần gọi lại `readyz` nếu lượt đầu vượt timeout API. Database bắt đầu trống và migration tự chạy khi triển khai image mới. Khi cập nhật schema, dùng migration tương thích với phiên bản API đang chạy vì chuyển phiên bản CloudFormation không hoàn tác DDL đã áp dụng. [Aurora auto-pause](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html)

### CI/CD cho nhánh `aws`

Mỗi lần push vào `aws`, GitHub Actions kiểm tra TypeScript và Prisma, triển khai stack `PayMates`, rồi phát hành frontend trên Amplify và chờ kết quả. CloudFormation áp dụng migration trước khi cập nhật API, theo thứ tự của stack CDK.

Stack `PayMatesCI` từ `infra/cdk/github-actions.yml` dùng GitHub OIDC provider của tài khoản AWS đã bootstrap. Stack lưu dải IPv4 dùng cho cấu hình Zalo trong SSM và cấp quyền deploy cho nhánh `aws` của repo này. Khi tạo lại `PayMatesCI`, truyền `PreviewCidr` và `AmplifyAppId` của môi trường đích.

### Secrets, upload và chi phí

- Để bật tích hợp, cập nhật secret trong output `IntegrationsSecretArn` với JSON chứa các khóa cần dùng như `OPENAI_API_KEY`, `OPENAI_LLM_MODEL`, `OPENAI_TRANSCRIBE_MODEL`, `ZALO_BOT_TOKEN` và `ZALO_WEBHOOK_SECRET`. Lambda API đọc giá trị mới ở lần cold start tiếp theo.
- API nhận ảnh OCR và tệp ghi âm qua multipart. Trên AWS Preview, giới hạn mỗi tệp là 4 MiB để chừa chỗ cho Base64 và metadata trong giới hạn 6 MB của Lambda. Output `DocumentsBucketName` là bucket S3 riêng tư có versioning. Luồng upload chứng từ lên S3 chưa có trong ứng dụng. [Giới hạn Lambda](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)
- Hai interface endpoint trên hai Availability Zone tính phí theo giờ và theo dữ liệu. Khi Aurora tạm dừng, phần lưu trữ và backup vẫn có thể phát sinh phí. `cdk destroy -c allowedCidr="$PREVIEW_CIDR"` tạo snapshot Aurora và giữ bucket S3 cùng secret database. [Chi phí PrivateLink](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-endpoints.html#vpc-endpoint-billing)

### Nhắc thanh toán qua Zalo Bot

1. Tạo bot trong Zalo Bot Creator. Đặt `ZALO_BOT_TOKEN` và `ZALO_WEBHOOK_SECRET` ở API server qua `.env` khi chạy local hoặc qua `IntegrationsSecretArn` trên AWS. [Tài liệu Zalo Bot Platform](https://bot.zapps.me/docs/)
2. Sau khi Amplify phát hành thành công, workflow `deploy-aws.yml` đọc `IntegrationsSecretArn`, kiểm tra callback bằng `ZALO_WEBHOOK_SECRET`, rồi gọi `setWebhook` với `ZaloWebhookUrl`. Bước này đạt khi Zalo trả `verification.ok = true`. Workflow bỏ qua đăng ký nếu cả hai giá trị Zalo đều để trống và báo lỗi nếu chỉ có một giá trị. Khi deploy thủ công hoặc thử qua HTTPS tunnel, dùng URL callback của môi trường đó và truyền cùng `ZALO_WEBHOOK_SECRET` vào `secret_token`. [Tài liệu setWebhook](https://bot.zapps.me/docs/apis/setWebhook/)
3. Người tổ chức chọn **Gửi vào nhóm Zalo** trong chi tiết hoạt động và tạo mã liên kết. Mời bot vào nhóm đích, rồi chọn `@` và bot trong Zalo trước khi dán `link-group <mã>` vào cùng tin nhắn. Quay lại PayMates hoặc bấm **Kiểm tra liên kết**, xem trước tin và bấm **Gửi vào nhóm**.

Mỗi hoạt động có một nhóm liên kết. Tin nhóm dẫn tới bảng quyết toán chung `/p/<activityId>` trên `API_WEB_ORIGIN` (mặc định `http://localhost:3000` khi phát triển local). Đặt biến này thành URL HTTPS của web thử nếu người nhận mở từ thiết bị khác. CDK đặt `NEXT_PUBLIC_WEB_BASE_URL` theo tên miền Amplify để giao diện dùng cùng tên miền khi sao chép link.

## Hợp đồng API

`document/openapi.yaml` mô tả hợp đồng PayMates. Các route vận hành `healthz` và `readyz` có OpenAPI 3.1 tại `/api/v1/openapi.json`.

## Kiểm tra

```powershell
npm run typecheck
npm run build
npm run db:validate
```

Nếu Docker Desktop đang chạy, kiểm tra thêm:

```powershell
docker compose up --build
Invoke-RestMethod http://localhost:3001/api/v1/healthz
Invoke-RestMethod http://localhost:3001/api/v1/readyz
```

## API nghiệp vụ phục vụ UI

Các route MVP được triển khai tại `apps/api/src/routes/ui-domain.ts` và dùng prefix `/api/v1`:

| Nhóm | Endpoint chính |
| --- | --- |
| Tài khoản | `GET /auth/terms/current`, `POST /auth/register`, `POST /auth/login`, `GET /me` |
| Danh tính | `GET /people`, `POST /people` |
| Nhóm lưu | `GET /groups`, `POST /groups` |
| Hoạt động | `GET /activities`, `POST /activities`, `GET /activities/:activityId` |
| Thành viên | `POST /activities/:activityId/members` |
| Hóa đơn | `GET/POST /activities/:activityId/receipts`, `PATCH /receipts/:receiptId` |
| Quyết toán | `GET /activities/:activityId/summary`, `POST /activities/:activityId/settlements/send`, `POST /settlements/:settlementId/repayments` |

Response được định hình theo UI: `members`, `invoices`, `participantIds`, số tiền VND nguyên, trạng thái hoạt động và số dư quyết toán. Request có thể gửi `Authorization: Bearer <accessToken>` hoặc `x-person-id` trong local.

Migration `20261201010000_ui_domain` bổ sung các bảng hóa đơn, dòng món, người tham gia, quyết toán, phương thức thanh toán và activity event. OCR/AI hiện dùng cùng contract hóa đơn/hoạt động; provider AI thật có thể cắm thêm mà không đổi UI response.

## Seed dữ liệu demo

Seed tạo dữ liệu mẫu idempotent cho người dùng, nhóm, hoạt động, thành viên, phương thức thanh toán, hóa đơn, món hàng, quyết toán và activity event.

Nếu chạy local với PostgreSQL đã có sẵn:

```powershell
npm run db:migrate:deploy
npm run db:seed
```

Nếu dùng Docker Compose:

```powershell
docker compose up -d --build
docker compose run --rm api node apps/api/dist/seed.js
```

Tài khoản demo:

```text
Email: minhtri.organizer@paymates.vn
Password: EmeraldPass2025!
```

Seed có thể chạy lại nhiều lần mà không tạo bản ghi trùng. Sau khi seed, có thể gửi `x-person-id: 00000000-0000-4000-8000-000000000001` khi test local API, hoặc đăng nhập để lấy access token.
