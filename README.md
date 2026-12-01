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

## Hợp đồng API và hướng triển khai AWS

`document/openapi.yaml` là hợp đồng PayMates hiện có và được giữ nguyên để mở rộng các route domain. Bộ khung hiện thực hóa các route vận hành cần nghiệm thu (`healthz`, `readyz`) và sinh OpenAPI 3.1 cho chúng tại `/api/v1/openapi.json`; các endpoint nghiệp vụ trong hợp đồng chưa được triển khai trong lần dựng nền tảng này.

Kiến trúc đích được giữ theo định hướng AWS:

- Next.js trên AWS Amplify Hosting.
- Hono dùng `apps/api/src/lambda.ts` làm handler AWS Lambda ARM64 sau API Gateway HTTP API; `src/server.ts` là entrypoint Node local riêng.
- Aurora PostgreSQL 17 Serverless v2.
- S3 private cho chứng từ và Secrets Manager cho secrets.
- AWS CDK v2 TypeScript tại `ap-southeast-1` là bước triển khai tiếp theo; lần này chỉ thiết lập và kiểm tra local, chưa tạo stack CDK.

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
