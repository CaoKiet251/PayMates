# PayMates

PayMates là ứng dụng quản lý chi phí chung cho các buổi đi ăn, chuyến đi và hoạt động nhóm. Người tổ chức ghi hóa đơn, chia tiền theo người hoặc theo món, chốt khoản phải thu và gửi lời nhắc qua Zalo. Trợ lý PayMates hỗ trợ những thao tác này bằng tiếng Việt qua giọng nói hoặc văn bản. Người dùng cũng có thể thao tác trực tiếp trên giao diện.

- [Chạy local](#chay-local)
- [Công nghệ và mã nguồn mở](#cong-nghe)
- [Luồng nghiệp vụ và trợ lý AI](#luong-ung-dung)
- [Kiến trúc và triển khai AWS](#trien-khai-aws)
- [Tài sản và công cụ AI](#tai-san)
- [Hợp đồng API và kiểm thử](#kiem-thu)

<a id="chay-local"></a>

## Chạy local

### Chạy toàn bộ bằng Docker Compose

Cần Docker Engine hoặc Docker Desktop kèm Compose v2. Chạy từ thư mục gốc của repo. Nếu đã có `.env`, giữ file đó và đối chiếu các biến còn thiếu với [`.env.example`](.env.example).

```bash
[ -f .env ] || cp .env.example .env
docker compose up -d --build
```

Trên PowerShell, dùng `Copy-Item .env.example .env` khi chưa có `.env`. Mở [PayMates](http://localhost:3000/app) và đăng ký tài khoản hoặc đăng nhập bằng [dữ liệu demo](#du-lieu-demo).

```mermaid
flowchart LR
    DB[("PostgreSQL 17<br/>Volume lưu dữ liệu")] -->|Healthcheck đạt| M["migrate<br/>Prisma migrate deploy"]
    M -->|Áp dụng schema thành công| API["Hono API<br/>Port 3001"]
    API -->|Healthcheck đạt| WEB["Next.js<br/>Port 3000"]
    USER["Trình duyệt"] --> WEB
    WEB -->|Rewrite /api/v1| API
    API -->|Prisma và pg| DB
    STORE[("SeaweedFS<br/>Volume lưu ảnh")] -->|Kho ảnh sẵn sàng| API
    API -->|S3 API| STORE
```

| Điểm truy cập | Dùng để |
| --- | --- |
| [localhost:3000/app](http://localhost:3000/app) | Giao diện PayMates |
| [localhost:3001/api/v1/healthz](http://localhost:3001/api/v1/healthz) | Kiểm tra process API |
| [localhost:3001/api/v1/readyz](http://localhost:3001/api/v1/readyz) | Kiểm tra API kết nối được PostgreSQL |
| [localhost:3001/api/v1/openapi.json](http://localhost:3001/api/v1/openapi.json) | OpenAPI cho health và readiness |

`docker compose logs -f web api` xem log ứng dụng. `docker compose down` dừng service và giữ volume PostgreSQL. Compose tự áp dụng migration đã có trước khi khởi động API. [compose.yaml](compose.yaml)

### Chạy API và web ngoài Docker

Cần Node.js **24.11+**, npm và PostgreSQL 17. Có thể dùng Compose riêng cho database để chạy API và web ở chế độ phát triển. Nếu dùng PostgreSQL có sẵn, đặt `DATABASE_URL` tương ứng trong `.env` và bỏ lệnh khởi động service `postgres`.

```bash
[ -f .env ] || cp .env.example .env
npm ci
docker compose up -d postgres
npm run db:migrate:deploy
npm run prisma:generate
npm run dev
```

Mặc định, trình duyệt gọi cùng origin trên cổng 3000 và Next.js chuyển tiếp request sang API trên cổng 3001. Khi sửa [schema Prisma](apps/api/prisma/schema.prisma), dùng `npm run db:migrate:dev` trên database phát triển để tạo migration. CI, Docker và AWS áp dụng migration bằng `prisma migrate deploy`.

### Bật tích hợp local

| Tính năng | Biến cần thiết |
| --- | --- |
| Trợ lý văn bản và OCR ảnh | `OPENAI_API_KEY` ở API. `OPENAI_LLM_MODEL` chọn model. Đặt `OPENAI_LLM_SERVICE_TIER=fast` để yêu cầu Fast mode trên Responses API theo mức giá Fast của OpenAI. |
| Trợ lý thoại | `OPENAI_API_KEY`, `OPENAI_REALTIME_ENABLED=true`. Có thể đổi `OPENAI_REALTIME_MODEL`, `OPENAI_REALTIME_VOICE` và `OPENAI_REALTIME_SPEED` (mặc định `1.0`, từ `0.25` đến `1.5`). Mở app trên localhost hoặc HTTPS và cấp quyền mic. |
| Zalo Bot | `ZALO_BOT_TOKEN` và `ZALO_WEBHOOK_SECRET` ở API. Đăng ký URL callback HTTPS cho bot khi thử từ bên ngoài. |
| Lưu ảnh hóa đơn và VietQR trên máy local | Docker Compose tự khởi động kho S3 tương thích và tạo bucket. |

Giữ khóa API và token trong môi trường server. [Mẫu biến môi trường](.env.example)

### Kho ảnh hóa đơn

**Docker local.** Service `receipt-storage` chạy SeaweedFS và tự tạo bucket `paymates-documents`. API ghi ảnh qua `http://receipt-storage:8333`. Trình duyệt mở URL đã ký qua `http://localhost:8333`. Ảnh nằm trong volume `receipt-storage-data` và được giữ khi chạy `docker compose down`. Có thể đổi cổng trên máy host bằng `RECEIPT_IMAGE_LOCAL_PORT`. [SeaweedFS Quick Start](https://github.com/seaweedfs/seaweedfs/blob/4.56/README.md#quick-start)

Khi chạy API ngoài Docker, khởi động kho bằng `docker compose up -d receipt-storage`, rồi đặt cấu hình sau trong shell chạy `npm run dev`. Các giá trị xác thực này dành cho kho local mặc định.

```bash
export RECEIPT_IMAGE_BUCKET=paymates-documents
export RECEIPT_IMAGE_ENDPOINT=http://localhost:8333
export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test
```

**AWS.** CDK truyền `RECEIPT_IMAGE_BUCKET` cho API và worker, đồng thời cấp quyền qua IAM role. Để trống cả `RECEIPT_IMAGE_ENDPOINT` và `RECEIPT_IMAGE_BROWSER_ENDPOINT` trong môi trường AWS để SDK dùng endpoint S3 theo region. Bucket riêng tư, ảnh được đọc qua URL ký có thời hạn. [Stack CDK](infra/cdk/paymates.ts), [Amazon S3 presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)

Profile `aws` vẫn cung cấp LocalStack tại `http://localhost:4566` để thử tích hợp AWS. CI dùng LocalStack cho kiểm thử S3. [Cấu hình CI](.github/workflows/deploy-aws.yml)

<a id="du-lieu-demo"></a>

### Dữ liệu demo

Chạy một trong hai lệnh trên môi trường local đã áp dụng migration. Seed có thể chạy lại nhiều lần.

```bash
# API chạy ngoài Docker
npm run db:seed

# API chạy trong Docker Compose
docker compose run --rm api node apps/api/dist/seed.js
```

Đăng nhập bằng `minhtri.organizer@paymates.vn` và mật khẩu `EmeraldPass2025!`. [Seed script](apps/api/src/seed.ts)

<a id="cong-nghe"></a>

## Công nghệ và mã nguồn mở

| Thành phần | Công nghệ |
| --- | --- |
| Web | Next.js 15 App Router, React 19, TypeScript, Tailwind CSS 4 |
| API | Hono 4 trên Node.js 24, Zod và Hono OpenAPI |
| Dữ liệu | PostgreSQL 17, Prisma Client và Prisma Migrate 7.10.1, driver `pg` qua `@prisma/adapter-pg` |
| VietQR | Workspace nội bộ `@paymates/vietqr` tạo payload dùng chung. Web render SVG, worker render PNG để gửi Zalo. |
| Tích hợp | OpenAI Responses, Realtime qua WebRTC, Audio Transcriptions, Zalo Bot Platform |
| Hạ tầng và CI/CD | Docker Compose, SeaweedFS, LocalStack, AWS CDK v2, CloudFormation, GitHub Actions và Amplify Hosting |

### Thư viện mã nguồn mở chính

| Thư viện | Mục đích | Giấy phép |
| --- | --- | --- |
| [Next.js](https://github.com/vercel/next.js), [React](https://github.com/facebook/react) | Routing, SSR và giao diện | MIT |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | Kiểu giao diện | MIT |
| [Hono](https://github.com/honojs/hono), [Hono OpenAPI](https://github.com/honojs/middleware/tree/main/packages/zod-openapi), [Zod](https://github.com/colinhacks/zod) | HTTP, khai báo OpenAPI và kiểm tra dữ liệu | MIT |
| [Prisma](https://github.com/prisma/prisma), [node-postgres](https://github.com/brianc/node-postgres) | Truy vấn, migration và kết nối database | Apache-2.0 (Prisma), MIT (node-postgres) |
| [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), [pngjs](https://github.com/pngjs/pngjs) | Tạo QR và mã hóa ảnh PNG | MIT |
| [AWS SDK for JavaScript v3](https://github.com/aws/aws-sdk-js-v3), [AWS CDK](https://github.com/aws/aws-cdk), [Constructs](https://github.com/aws/constructs) | Truy cập tài nguyên AWS và khai báo hạ tầng | Apache-2.0 |
| [TypeScript](https://github.com/microsoft/TypeScript), [tsx](https://github.com/privatenumber/tsx), [dotenv](https://github.com/motdotla/dotenv) | Kiểm tra kiểu, chạy TypeScript và nạp cấu hình | Apache-2.0 (TypeScript), MIT (tsx), BSD-2-Clause (dotenv) |
| [Mermaid](https://github.com/mermaid-js/mermaid) | Sơ đồ trong README | MIT |

Xem phiên bản chính xác và cây phụ thuộc của các workspace trong [package-lock.json](package-lock.json). Module [`@paymates/vietqr`](packages/vietqr/) là mã nội bộ của dự án.

<a id="luong-ung-dung"></a>

## Luồng nghiệp vụ và trợ lý AI

### Vòng đời hoạt động và quyết toán

```mermaid
flowchart TD
    CREATE["Tạo hoạt động và thêm thành viên"] --> ACTIVE["Đang diễn ra<br/>Ghi hóa đơn thủ công hoặc đọc ảnh bằng OCR"]
    ACTIVE --> SPLIT["Chọn người trả và chia tiền<br/>Theo tổng hóa đơn hoặc từng món"]
    SPLIT --> FINISH["Người tổ chức kết thúc hoạt động<br/>Khóa thêm hóa đơn mới"]
    FINISH --> READY{"Hóa đơn đã duyệt hết và số dư bằng 0?"}
    READY -->|Có| DONE["Đã hoàn tất"]
    READY -->|Chưa| SETTLE["Chờ quyết toán"]
    SETTLE --> APPROVE["Duyệt các hóa đơn còn cần làm rõ"]
    APPROVE --> DUE{"Còn khoản cần thu?"}
    DUE -->|Không| DONE
    DUE -->|Có| PAY["Xem khoản phải trả<br/>Hiện VietQR khi có thông tin nhận tiền hợp lệ"]
    PAY --> REMIND["Tùy chọn gửi lời nhắc hoặc link qua Zalo"]
    PAY --> RECORD["Ghi nhận khoản đã thanh toán"]
    REMIND --> RECORD
    RECORD --> PAID{"Tất cả khoản phải trả đã được ghi nhận?"}
    PAID -->|Có| DONE
    PAID -->|Còn khoản| PAY
```

Bảng quyết toán có thể chia sẻ tại `/p/<activityId>`. VietQR cung cấp thông tin chuyển khoản. Trạng thái hoàn tất dựa trên các khoản thanh toán đã được ghi nhận trong PayMates. [Luồng hoạt động](apps/api/src/routes/activities.ts), [quyết toán](apps/api/src/routes/settlements.ts)

### Luồng trợ lý tiếng Việt

```mermaid
sequenceDiagram
    actor U as Người dùng
    participant W as PayMates Web
    participant A as Hono API
    participant D as PostgreSQL
    participant M as OpenAI Responses
    participant R as OpenAI Realtime

    U->>W: Mở trợ lý
    opt Bật voice và cấp quyền mic
        W->>A: Xin client secret ngắn hạn
        A->>R: Tạo thông tin phiên Realtime
        A-->>W: Client secret
        W->>R: Kết nối WebRTC
    end
    W->>A: Gửi lượt greeting và ngữ cảnh đang xem
    A->>D: Đọc ngữ cảnh trong phạm vi tài khoản
    A->>M: Tạo lời chào
    A-->>W: Lời chào theo ngữ cảnh
    Note over W: Dùng lời chào dự phòng nếu API chậm hoặc lỗi
    opt Voice sẵn sàng
        W->>R: Yêu cầu đọc lời chào
        R-->>W: Audio
    end
    alt Người dùng nói
        U->>W: Nói yêu cầu
        W->>R: Truyền âm thanh mic
        R-->>W: Bản chép lời
    else Người dùng nhập chữ
        U->>W: Nhập yêu cầu
    end
    W->>A: Gửi lượt hội thoại, tham chiếu và bản nháp
    A->>M: Gửi system prompt, ngữ cảnh và công cụ
    opt Model gọi công cụ
        M-->>A: Tên công cụ và tham số
        A->>D: Kiểm tra quyền và tra cứu dữ liệu
        A->>M: Trả kết quả nếu cần vòng xử lý tiếp
    end
    A-->>W: Trả lời, thẻ dữ liệu hoặc hành động đã chuẩn bị
    alt Yêu cầu kết thúc hoạt động đã rõ
        W->>A: Kết thúc hoạt động ngay
    else Hành động cần duyệt
        W-->>U: Hiện bản xem trước
        U->>W: Xác nhận
        W->>A: Gọi API nghiệp vụ để lưu hoặc gửi
    end
    W-->>U: Hiện kết quả và tiếp tục phiên
```

Browser gửi tối đa 12 tin nhắn gần nhất cùng màn hình hiện tại và bản nháp liên quan. Backend tra cứu theo quyền tài khoản, xác thực tham số tool bằng Zod và giới hạn tối đa 4 lượt gọi model mỗi turn. Khi ý định tạo hoạt động đã rõ và thành viên đã được xác định, web gọi API tạo trực tiếp. Với yêu cầu kết thúc rõ ràng, web gọi API kết thúc trực tiếp và giữ bản nháp hóa đơn chưa lưu trong phiên. Lưu hóa đơn, ghi nhận đã thu và gửi nhắc vẫn có bước xem trước. Ảnh hóa đơn đi qua route OCR riêng rồi cập nhật bản nháp trong phiên. [AssistantDock](apps/web/app/paymates-ui/agent/AssistantDock.tsx), [voice hook](apps/web/app/paymates-ui/agent/useAssistantVoice.ts), [orchestration](apps/api/src/ai/assistant.ts), [system prompt](apps/api/src/ai/assistantPrompt.ts)

<a id="trien-khai-aws"></a>

## Kiến trúc và triển khai AWS

Stack [`PayMates`](infra/cdk/paymates.ts) chạy tại Singapore (`ap-southeast-1`). Amplify Hosting phục vụ Next.js SSR. Trình duyệt gọi API Gateway REST trực tiếp và dùng OpenAI Realtime qua WebRTC khi bật thoại. Backend và worker chạy trên Lambda Node.js 24 ARM64.

```mermaid
flowchart TB
    USER["Trình duyệt PayMates"]
    OPENAI["OpenAI<br/>Responses, Realtime, Transcriptions"]
    ZALO["Zalo Bot Platform"]

    subgraph AWS["AWS Singapore · ap-southeast-1"]
        AMP["Amplify Hosting<br/>Next.js SSR"]
        GW["API Gateway REST"]
        S3[("S3 riêng tư<br/>Ảnh hóa đơn và VietQR")]
        SM["Secrets Manager"]
        SQS["SQS · Hàng đợi nhắc cá nhân"]
        DLQ["SQS · Dead-letter queue"]
        RULE["EventBridge · Bảo trì định kỳ"]
        EGRESS["Lambda tích hợp<br/>Ngoài VPC"]

        subgraph VPC["VPC cô lập · Hai Availability Zone"]
            subgraph APP["Subnet ứng dụng"]
                API["Lambda API · Hono"]
                JOB["Lambda worker"]
                MIG["Lambda migration"]
                ENDPOINTS["VPC endpoints<br/>Lambda, Secrets Manager, SQS, S3"]
            end
            subgraph DATA["Subnet database"]
                DB[("Aurora PostgreSQL 17<br/>Serverless v2")]
            end
        end

        GW --> API
        API -->|TLS| DB
        JOB -->|TLS| DB
        MIG -->|Áp dụng migration qua TLS| DB
        API --> ENDPOINTS
        JOB --> ENDPOINTS
        MIG -->|Đọc secret database| ENDPOINTS
        ENDPOINTS --> SM
        ENDPOINTS -->|Gateway endpoint| S3
        ENDPOINTS -->|Đưa lượt nhắc vào hàng đợi| SQS
        ENDPOINTS -->|Gọi Lambda qua PrivateLink| EGRESS
        SQS -->|Kích hoạt worker| JOB
        SQS -->|Quá số lần nhận| DLQ
        RULE -->|Mỗi 15 phút| JOB
    end

    USER -->|HTTPS| AMP
    USER -->|HTTPS| GW
    USER -.->|Xem ảnh qua URL ký| S3
    USER <-->|WebRTC| OPENAI
    EGRESS -->|HTTPS| OPENAI
    EGRESS -->|HTTPS| ZALO
    ZALO -->|Webhook| AMP
    AMP -->|Chuyển tiếp webhook| GW
```

VPC có subnet cô lập trên hai Availability Zone, với 0 NAT Gateway và 0 Internet Gateway. Aurora có một writer, lưu backup 7 ngày, tự giảm về 0 ACU sau 10 phút không có kết nối và có thể tăng đến 2 ACU. Secrets Manager lưu cấu hình server. Lambda tích hợp gọi các endpoint OpenAI và Zalo đã được khai báo trong code. [AWS Lambda PrivateLink](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-endpoints.html)

Tài nguyên vận hành gồm ECR cho image Lambda, CloudWatch Logs cho log, IAM cho quyền truy cập, SSM Parameter Store cho dải IP liên kết Zalo thủ công và CloudFormation cho triển khai stack. Trang preview hỗ trợ đăng ký và đăng nhập qua IPv4 hoặc IPv6. Các thao tác workspace áp dụng kiểm tra quyền của API.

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

Mỗi lần push vào `aws`, GitHub Actions kiểm tra TypeScript, chạy migration, test API với PostgreSQL tạm và S3 giả lập qua LocalStack, rồi build Next.js với cấu hình Amplify. Sau khi CloudFormation áp dụng migration và cập nhật API, workflow chờ `/api/v1/readyz` thành công trước khi phát hành frontend trên Amplify.

```mermaid
flowchart TD
    PUSH["Push lên nhánh aws"] --> CHECK["GitHub Actions<br/>Typecheck, Prisma và unit test"]
    CHECK --> TEST["Migration và test API<br/>PostgreSQL tạm, S3 LocalStack"]
    TEST --> WEB["Kiểm tra build Next.js"]
    WEB --> LOGIN["Dùng GitHub OIDC lấy quyền AWS"]
    LOGIN --> CDK["CDK build image ARM64<br/>Đưa image lên ECR"]
    CDK --> CF["CloudFormation<br/>Chạy migration rồi cập nhật API"]
    CF --> READY["API và database trả readyz thành công"]
    READY --> HEAD{"Commit còn là HEAD của aws?"}
    HEAD -->|Có| RELEASE["Phát hành frontend trên Amplify"]
    HEAD -->|Có commit mới| NEXT["Để lượt deploy mới phát hành frontend"]
    RELEASE -->|Thành công, còn là HEAD| ZALO["Đăng ký và xác minh webhook nếu đã cấu hình Zalo"]
```

Stack `PayMatesCI` từ `infra/cdk/github-actions.yml` dùng GitHub OIDC provider của tài khoản AWS đã bootstrap. Stack lưu dải IPv4 dùng cho cấu hình Zalo trong SSM và cấp quyền deploy cho nhánh `aws` của repo này. Khi tạo lại `PayMatesCI`, truyền `PreviewCidr` và `AmplifyAppId` của môi trường đích.

### Secrets, upload và chi phí

- Để bật tích hợp, cập nhật secret JSON từ output `IntegrationsSecretArn`. Trợ lý thoại cần `"OPENAI_REALTIME_ENABLED": "true"` và `OPENAI_API_KEY`. Có thể cấu hình thêm `OPENAI_REALTIME_MODEL`, `OPENAI_REALTIME_VOICE`, `OPENAI_REALTIME_SPEED`, `OPENAI_LLM_MODEL` và `OPENAI_TRANSCRIBE_MODEL`. Lambda đọc lại secret ở lần cold start tiếp theo.
- API nhận ảnh OCR, ảnh hóa đơn và tệp ghi âm qua multipart. Trên AWS Preview, giới hạn mỗi tệp là 4 MiB để chừa chỗ cho Base64 và metadata trong giới hạn 6 MB của Lambda. Bucket riêng tư `DocumentsBucketName` lưu ảnh hóa đơn và ảnh VietQR. Ứng dụng cấp URL ký có thời hạn để xem ảnh. [Giới hạn Lambda](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)
- Lambda xử lý nhắc thanh toán cá nhân qua SQS. EventBridge chạy mỗi 15 phút để dọn ảnh hóa đơn chưa gắn và đưa lại các lượt nhắc đang chờ vào hàng đợi.
- Ba interface endpoint cho Secrets Manager, Lambda và SQS trên hai Availability Zone tính phí theo giờ và theo dữ liệu. S3 dùng gateway endpoint. Khi Aurora tạm dừng, phần lưu trữ và backup vẫn có thể phát sinh phí. `cdk destroy -c allowedCidr="$PREVIEW_CIDR"` tạo snapshot Aurora và giữ bucket S3 cùng secret database. [Chi phí PrivateLink](https://docs.aws.amazon.com/lambda/latest/dg/configuration-vpc-endpoints.html#vpc-endpoint-billing)

### Nhắc thanh toán qua Zalo Bot

1. Tạo bot trong Zalo Bot Creator. Đặt `ZALO_BOT_TOKEN` và `ZALO_WEBHOOK_SECRET` ở API server qua `.env` khi chạy local hoặc qua `IntegrationsSecretArn` trên AWS. [Tài liệu Zalo Bot Platform](https://bot.zapps.me/docs/)
2. Sau khi Amplify phát hành thành công, workflow `deploy-aws.yml` đọc `IntegrationsSecretArn`, kiểm tra callback bằng `ZALO_WEBHOOK_SECRET`, rồi gọi `setWebhook` với `ZaloWebhookUrl`. Bước này đạt khi Zalo trả `verification.ok = true`. Workflow bỏ qua đăng ký nếu cả hai giá trị Zalo đều để trống và báo lỗi nếu chỉ có một giá trị. Khi deploy thủ công hoặc thử qua HTTPS tunnel, dùng URL callback của môi trường đó và truyền cùng `ZALO_WEBHOOK_SECRET` vào `secret_token`. [Tài liệu setWebhook](https://bot.zapps.me/docs/apis/setWebhook/)
3. Người tổ chức chọn **Gửi vào nhóm Zalo** trong chi tiết hoạt động và tạo mã liên kết. Mời bot vào nhóm đích, rồi chọn `@` và bot trong Zalo trước khi dán `link-group <mã>` vào cùng tin nhắn. Quay lại PayMates hoặc bấm **Kiểm tra liên kết**, xem trước tin và bấm **Gửi vào nhóm**.

Mỗi hoạt động có một nhóm liên kết. Tin nhóm dẫn tới bảng quyết toán chung `/p/<activityId>` trên `API_WEB_ORIGIN` (mặc định `http://localhost:3000` khi phát triển local). Đặt biến này thành URL HTTPS của web thử nếu người nhận mở từ thiết bị khác. CDK đặt `NEXT_PUBLIC_WEB_BASE_URL` theo tên miền Amplify để giao diện dùng cùng tên miền khi sao chép link.

<a id="tai-san"></a>

## Tài sản và nguồn sử dụng

| Tài sản | Vị trí hoặc nguồn | Vai trò |
| --- | --- | --- |
| Logo và avatar trợ lý | [Ảnh chạy trên web](apps/web/public/assets/agent/) và [bản lưu icon](icon/) | Nhận diện PayMates, favicon, nút nổi và trạng thái trợ lý |
| Ảnh nền và ảnh hóa đơn mẫu | [Ảnh trong repo](apps/web/app/paymates-ui/assets/images/) | Nền đăng nhập và dữ liệu minh họa hóa đơn |
| Plus Jakarta Sans, Space Grotesk, JetBrains Mono | [Plus Jakarta Sans OFL](https://github.com/google/fonts/blob/main/ofl/plusjakartasans/OFL.txt), [Space Grotesk OFL](https://github.com/google/fonts/blob/main/ofl/spacegrotesk/OFL.txt), [JetBrains Mono OFL](https://github.com/google/fonts/blob/main/ofl/jetbrainsmono/OFL.txt) | Font giao diện tải từ Google Fonts, SIL Open Font License 1.1 |
| Material Symbols Outlined | [Google Material Symbols](https://developers.google.com/fonts/docs/material_symbols) | Biểu tượng giao diện tải từ Google Fonts, Apache-2.0 |
| Tài liệu và mẫu giao diện | [ERD](document/PayMates-ERD.drawio), [từ điển dữ liệu](document/PayMates-Tu-dien-du-lieu.docx), [OpenAPI](document/openapi.yaml), [UI preview](document/agent-ui-preview.html) | Sơ đồ dữ liệu, hợp đồng API và mẫu tương tác |
| Dữ liệu demo | [Seed backend](apps/api/src/seed.ts), [dữ liệu mẫu UI](apps/web/app/paymates-ui/data/seedData.ts) | Tài khoản, hoạt động và hóa đơn để chạy thử local |

Repo lưu các tệp ảnh thương hiệu và ảnh mẫu. Nguồn tạo và giấy phép của từng ảnh chưa được ghi trong repo.

### Công cụ AI đã dùng

| Công cụ | Dùng ở đâu | Công việc |
| --- | --- | --- |
| OpenAI Responses API | Runtime | Xử lý lời chào theo ngữ cảnh, điều phối tool, trích xuất dữ liệu hóa đơn từ ảnh và xử lý văn bản theo schema |
| OpenAI Realtime API | Runtime | Bản chép lời tiếng Việt qua WebRTC và phát audio phản hồi. Model và giọng được chọn bằng cấu hình server. |
| OpenAI Audio Transcriptions API | Runtime | Nhận dạng tiếng nói từ tệp âm thanh ở các luồng upload |
| OpenAI Codex | Phát triển | Khảo sát repo, hỗ trợ chỉnh sửa code, kiểm tra build, Docker, IaC và tài liệu |

Các tích hợp runtime nằm trong [OpenAI provider](apps/api/src/ai/openai.ts) và [Realtime voice hook](apps/web/app/paymates-ui/agent/useAssistantVoice.ts).

<a id="kiem-thu"></a>

## Hợp đồng API và kiểm thử

[OpenAPI nghiệp vụ](document/openapi.yaml) mô tả các endpoint PayMates. [`/api/v1/openapi.json`](http://localhost:3001/api/v1/openapi.json) mô tả health và readiness. API nghiệp vụ yêu cầu `Authorization: Bearer <accessToken>` cho các thao tác cần đăng nhập. Các điểm đọc công khai phục vụ trang quyết toán được kiểm soát riêng.

| Nhóm | Endpoint chính sau prefix `/api/v1` |
| --- | --- |
| Tài khoản và danh bạ | `POST /auth/register`, `POST /auth/login`, `GET /me`, `GET /people` |
| Hoạt động | `GET /activities`, `POST /activities`, `GET /activities/:activityId`, `POST /activities/:activityId/finish` |
| Hóa đơn | `GET/POST /activities/:activityId/receipts`, `PATCH /receipts/:receiptId`, `POST /activities/:activityId/receipt-images` |
| Quyết toán | `GET /activities/:activityId/summary`, `POST /activities/:activityId/settlements/mark-paid` |
| Trợ lý AI | `POST /ai/assistant/turn`, `POST /ai/realtime/client-secret`, `POST /ai/ocr-receipt`, `POST /ai/transcribe` |
| Zalo | `POST /zalo/webhook`, `POST /zalo/activities/:activityId/personal-reminders/preview` |

```bash
npm run typecheck
npm run db:validate
npm run build
node --import tsx --test apps/api/test/openai.test.ts apps/web/test/*.test.ts
node --test scripts/register-zalo-webhook.test.mjs
```

Các test tích hợp API cần `PAYMATES_TEST_DATABASE_URL` trỏ đến database tạm đã áp dụng migration. Test ảnh hóa đơn và VietQR cần thêm bucket S3 giả lập. [Cấu hình CI](.github/workflows/deploy-aws.yml)

GitHub hiển thị các sơ đồ ngay trong README khi xem bản Markdown đã render. [GitHub Docs về Mermaid](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams)
