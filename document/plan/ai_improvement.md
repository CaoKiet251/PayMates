# Thiết kế kỹ thuật AI Agent cho PayMates

## Kế hoạch tiếp theo trên nhánh đã merge `cc99905`

**Mục tiêu của lượt voice này là hoàn thành việc người dùng vừa giao.** Khi Phúc mở “Tạo hoạt động mới với AI” và nói “Chúng tôi đi ăn chiều, tôi, Kiệt và Lâm”, Agent đáp **“Được rồi, mình sẽ tạo hoạt động Đi ăn chiều cho bạn.”** Trong lúc câu này phát, PayMates lưu hoạt động với Phúc, Kiệt và Lâm. Khi API trả ID, màn hình hiện **“Đã tạo Đi ăn chiều · 3 thành viên”** cùng nút **Mở hoạt động**. Phúc có thể nói ngay “Thêm hóa đơn nước 90 nghìn” và Agent biết câu này nói về hoạt động vừa tạo.

Các quyết định và tiêu chí dưới đây áp dụng cho vòng phát triển tới. Phần sau mục này lưu khảo sát các phiên bản trước. Đặc biệt, tiêu chí “một lần xác nhận” trong kế hoạch cũ được thay bằng **không cần xác nhận khi tạo hoạt động thuần đã rõ ý định và thành viên**.

### Những điểm phải đổi trong orchestration hiện tại

| Điểm đã đối chiếu trên working tree | Hệ quả với người dùng |
|---|---|
| Hai nút “Trợ lý AI” và “Tạo hoạt động mới với AI” cùng gọi `openVoiceAgent()`. `loadWorkspace()` còn gán `selectedActivityId` bằng hoạt động đầu tiên ngay cả ở tổng quan. [App.tsx](apps/web/app/paymates-ui/App.tsx) | Agent đánh mất tín hiệu mạnh nhất về mục đích mở mic. ID đang được chọn trong state chưa đủ để khẳng định người dùng đang xem chuyến nào. |
| `update_activity_draft` nhận đủ title/members rồi tự dựng câu hỏi, tạo `pending` và chuyển sang `confirming`. Client chờ ASR final, gọi model, chờ `response.done`, sau đó mới tạo audio. `handleAgentAction` phân giải tên sau xác nhận và chờ tải lại cả workspace. [Dock](apps/web/app/paymates-ui/agent/AiAgentDock.tsx) · [Handler](apps/web/app/paymates-ui/App.tsx) | Chỉnh lời trong system prompt vẫn để lại một lượt “Đồng ý”. Việc tải lại detail và summary của từng hoạt động còn kéo dài đường báo kết quả. |
| Khi nhận `session.updated`, dock yêu cầu model đọc nguyên văn lời chào. Snapshot khi mở phiên chứa tiêu đề hoạt động và hóa đơn. Danh sách tool hiện có chỉ xử lý bản nháp, điều hướng và xác nhận/hủy. [AiAgentDock.tsx](apps/web/app/paymates-ui/agent/AiAgentDock.tsx) | Agent có thể nhận ra một tiêu đề nhưng thiếu đường tra cứu thông tin mới nhất, tổng số người còn nợ và các hoạt động đã kết thúc. |

### 1. Tạo ngay từ một câu nói

1. Truyền `entryIntent` từ nút mở vào dock (`create_activity` hoặc `assistant`), kèm ID hoạt động **đang hiển thị** nếu ở màn chi tiết. Model phân loại lượt thành tạo, hỏi dữ liệu, sửa hoặc hủy và trích xuất các trường trong cùng lần gọi. Ý định của câu hiện tại có ưu tiên cao hơn điểm vào. “Chuyến đi ăn chiều hôm trước có ai chưa trả?” luôn đi theo đường đọc. Ở trợ lý chung, câu kể kế hoạch mới có tên hoạt động và người tham gia như ví dụ đầu mục được phép tạo. Câu kể quá khứ đơn thuần hoặc giả định như “nếu đi cùng Kiệt thì sao?” chưa đủ căn cứ ghi.
2. Trong nhánh tạo, dùng lại logic suy tiêu đề, quy “tôi” về actor và `matchPeople` **trước khi** chuyển sang trạng thái ghi. Thành viên khớp duy nhất dùng ID cũ, tên mới rõ ràng dùng `newMemberNames` như form đang làm. Nếu có hai người tên Kiệt, giữ tên hoạt động và Lâm rồi hỏi đúng một câu “Kiệt Nguyễn hay Kiệt Trần?”. Số người suy từ danh sách đã phân giải. Ngày và mô tả là tùy chọn. Nếu lượt có cả khoản chi, giữ phần khoản chi trong draft riêng để duyệt và nói rõ phần nào đã lưu.
3. Khi đủ dữ liệu, cố định payload và `clientRequestId` theo lượt trước khi chạy effect. Khởi phát audio nhận việc và `createActivity` song song ngay sau khi kiểm tra hợp lệ. Nhánh này bỏ `pending` và nút xác nhận. Giữ bước duyệt cho thay đổi số tiền, đánh dấu đã thu và gửi nhắc Zalo. Cập nhật đồng bộ tool description, snapshot rule `writesRequireConfirmation`, handler và UI để chúng áp dụng cùng chính sách.
4. Dùng ID trong kết quả POST làm đích cho nút mở và lượt nói tiếp. Tách ACK khỏi refresh detail/summary, chỉ cập nhật hoạt động vừa tạo. Khi mất ACK, hiện “Đang kiểm tra kết quả” và retry cùng khóa với cùng payload, kể cả reconnect. Trên lỗi xác định, giữ draft cùng lỗi có thể sửa. Đóng mic hoặc ngắt lời dừng audio, còn trạng thái của request đã gửi được đối soát riêng. API sẵn có đã ghi hoạt động, liên hệ mới và khóa chống trùng trong cùng transaction. [API tạo hoạt động](apps/api/src/routes/activities.ts) · [runAiMutation](apps/api/src/lib/ai-mutation.ts)

### 2. Chào theo ngữ cảnh mà người dùng có thể ngắt ngay

Chọn **một** tín hiệu cho mỗi lần mở, theo thứ tự bên dưới. Lời chào do ứng dụng chọn từ vài biến thể tiếng Việt theo dữ kiện thực, phát qua đường audio sẵn có. Như vậy lần mở phiên chỉ cần một lượt tạo audio. Giữ chủ đề vừa chào trong phiên để hiểu câu tiếp theo như “còn ai chưa trả?”.

| Khi mở Agent | Ví dụ lời chào | Nguồn dữ liệu |
|---|---|---|
| Mở từ “Tạo hoạt động mới với AI” | “Chào Phúc, hôm nay bạn định làm gì cùng mọi người?” | Mục đích của nút mở |
| Đang xem một chuyến có tên và thời điểm phù hợp | “Chào Phúc, chuyến Đà Lạt của bạn thế nào rồi?” | Tiêu đề và ngày bắt đầu của hoạt động đang xem. Với chuyến còn ở tương lai, hỏi về việc chuẩn bị. Với tên chung, dùng chính tên hoạt động. |
| Ở tổng quan, có số liệu quyết toán đã kiểm tra | “Chào Phúc, bạn có hai hoạt động đang chờ thanh toán.” | Số hoạt động có ít nhất một thành viên còn khoản phải trả đã chốt, trong phạm vi của actor |
| Có hoạt động gần đây, hoặc workspace trống | “Mình giúp gì cho buổi ăn chiều với Kiệt hôm trước?” hoặc “Chào Phúc, mình nghe đây.” | Chỉ dùng tên người, hoạt động và mốc thời gian có trong kết quả đọc |

Khi người dùng bấm mở, khởi động mic/WebRTC và lấy ngữ cảnh song song. Ưu tiên dữ kiện từ màn đang xem. Với tổng quan, cho request đọc đến lúc phiên sẵn sàng phát câu đầu. Nếu quá hạn hoặc đọc lỗi, chào trung tính một lần. Sự kiện bắt đầu nói của user hủy lời chào đang xếp hàng hoặc đang phát. Ghi nhận chủ đề đã dùng để tránh lặp một lời nhắc công nợ mỗi lần mở lại. Snapshot gửi model chỉ cần điểm vào, đối tượng đang xem và chủ đề đã nhắc. Các chi tiết cũ lấy theo câu hỏi.

### 3. Tra cứu hoạt động cũ và người chưa thanh toán

Thêm một tool chỉ đọc `query_activities` trong dock, gọi endpoint xác thực đề xuất `POST /api/v1/ai/workspace-query`. Dùng chung hàm đọc cho lời chào và đường nhập chữ. Model chọn mục đích, server phân giải đối tượng, tính số và trả dữ kiện. Hợp đồng tối thiểu gồm ba phần sau.

| Trường | Hợp đồng đề xuất |
|---|---|
| Input | `kind = search / detail / unpaid / overview`, phạm vi một hoạt động hoặc toàn workspace, ID hoặc cụm tên, khoảng ngày, tùy chọn trả danh sách người và cursor. Zod kiểm tra enum, độ dài và giới hạn trang. Actor lấy từ phiên đăng nhập. |
| Output | `ok / ambiguous / empty`, `asOf`, phạm vi đã dùng, ID và tên hoạt động, số đếm toàn tập, dòng chi tiết phân trang. Với tên trùng, trả vài lựa chọn có ngày. Lỗi quyền hoặc dữ liệu không khả dụng có trạng thái riêng với kết quả đếm bằng 0. |
| Theo dõi ngữ cảnh | Tên được nêu rõ trong câu → đối tượng ở lượt ngay trước → màn chi tiết đang xem. “Tất cả các chuyến” chọn toàn workspace. Khi tìm chuyến cũ, bao gồm cả `completed` và resolve tên tiếng Việt có/không dấu. Với “chuyến Đà Lạt lần trước”, dùng ngày để chọn nếu xác định được. Hai kết quả còn mơ hồ thì hiện nút chọn một lần. |

**Định nghĩa con số trước khi cho Agent đọc thành tiếng.** “Dang dở” đếm hoạt động ở các trạng thái UI `active`, `clarification`, `settlement`. “Có người chưa thanh toán” đếm hoạt động có `paymentReady` và có thành viên active với `amountDue > 0`. Công nợ chưa duyệt được ghi là “tạm tính” nếu người dùng muốn xem. “Bao nhiêu người?” đếm `distinct personId` trong phạm vi hỏi. Một người còn nợ ở hai chuyến được tính một người và hai khoản theo hoạt động. “Tôi còn phải trả bao nhiêu?” lọc chính actor. “Ai còn nợ tôi?” cần xác lập bên được nhận tiền trước khi quy khoản phải trả của nhóm cho actor. [Tổng kết nghiệp vụ](apps/api/src/routes/settlements.ts) · [Trạng thái hoạt động](apps/web/app/paymates-ui/types.ts)

Tách phép tính hiện có trong `activitySummary` thành hàm dùng chung cho summary và query. Query lọc `activityAccess(actor.id)` ngay từ đầu, kể cả khi đã biết ID hay phân trang. Route summary phục vụ cả trang công khai và có fallback đọc public. Đường tra cứu của Agent phải dùng truy vấn riêng có actor. Đọc theo lô các hoạt động đã lọc, chiếu đúng trường cần tính, giữ kết quả đếm toàn tập độc lập với giới hạn danh sách. Với workspace lớn, đo số query và p95 trước khi cân nhắc lưu bảng tổng hợp. Chỉ chuyển sang model tên, số và ID cần cho câu trả lời. [Phạm vi truy cập](apps/api/src/routes/shared.ts) · [Route summary](apps/api/src/routes/settlements.ts)

Ví dụ với dữ liệu kiểm thử, “Chuyến Đà Lạt tháng trước còn mấy người chưa trả?” → API trả hai người trong một chuyến → Agent nói **“Chuyến Đà Lạt còn hai người chưa thanh toán.”** Thẻ có tên chuyến, nút xem chi tiết. “Ai vậy?” dùng lại ID chuyến để đọc tên. “Còn tất cả các chuyến?” đổi phạm vi và đếm lại. Với câu đếm đơn giản, handler dựng trực tiếp một câu từ kết quả và gọi `speak`, tiết kiệm một lượt sinh văn bản. Query lỗi thì báo chưa đọc được dữ liệu. Trong lúc tra cứu, trạng thái hiển thị “Đang xem quyết toán”, giữ mic sẵn cho câu tiếp.

### Thứ tự triển khai và tiêu chí nghiệm thu

| Mốc | Bàn giao | Cách quyết định đạt |
|---|---|---|
| 1 · Tạo ngay | Điểm vào có intent, phân giải tên trước khi ghi, ACK độc lập với refresh | Phát lại đúng audio Piper “chúng tôi đi ăn chiều, tôi kiệt và lâm”. Sau một lượt có một hoạt động, đúng ba người, không câu hỏi, không cần chạm. Replay tool và mất ACK vẫn có đúng một bản ghi. Câu hỏi về bữa trước tạo 0 bản ghi. Hai Kiệt chỉ hỏi chọn Kiệt. |
| 2 · Dữ liệu đọc | Endpoint, bộ tính số dư chung, tool và câu hỏi nối tiếp | Fixture gồm chuyến đã đóng, hai chuyến trùng tên, một người ở hai chuyến, hóa đơn chưa duyệt, đã trả một phần và đã trả hết. Đối chiếu số và tên với summary cùng thời điểm. Tài khoản khác ngoài hoạt động đọc được 0 dòng của hoạt động đó. Sau khi đánh dấu đã thu, lượt hỏi kế tiếp thấy số mới. |
| 3 · Lời chào | Dùng điểm vào và dữ liệu đọc mốc 2, ngắt lời và fallback | Replay mở từ tổng quan, chuyến đang xem, workspace trống và query bị chậm. Mỗi lần mở phát tối đa một câu chào. Người nói chen vẫn có transcript và được xử lý đúng một lần. |

Đo trên cùng audio, thiết bị và workspace trước/sau. Ghi thời điểm kết thúc câu trong audio fixture, VAD stop, ASR final, tool ready, audio thực sự bắt đầu phát, POST ACK và thẻ kết quả xuất hiện. Chỉ số chính là **hết câu → nghe tiếng Agent** và **hết câu → hoạt động dùng được**, tách p50/p95 của phiên ấm khỏi thời gian mở mic lần đầu. Mục tiêu thử nghiệm cho ca mẫu là p95 nghe câu nhận việc trong 2 giây ở phiên ấm và giảm một lượt nói của người dùng. Con số 2 giây là ngân sách thiết kế cần đo. Nếu ASR/tool chiếm phần lớn thời gian, thử xử lý audio sớm trên cùng corpus rồi so lỗi tên riêng trước khi đổi đường mặc định. Với Q&A, đo thêm tỷ lệ số đếm khớp summary và tỷ lệ câu hỏi đọc bị phân loại nhầm thành lệnh ghi.

## Khảo sát và kế hoạch trước khi đổi chính sách xác nhận

**Ưu tiên đầu tiên là để người dùng nói một lần, nhìn thấy PayMates hiểu gì và sửa ngay chỗ sai.** Với câu “Trong chuyến Đà Lạt, thêm hóa đơn cà phê 185 nghìn, Lan trả, chia đều cho Lan, Bình và mình”, nếu các tên khớp duy nhất, lượt tiếp theo nên là thẻ duyệt hóa đơn 185.000 ₫, mỗi người khoảng 61.667 ₫. Người dùng có thể đổi người trả ngay trên thẻ hoặc xác nhận lưu. Nếu nhóm có hai người tên Lan, agent chỉ cần hỏi “Lan Nguyễn hay Lan Trần là người trả?”. Khi đó ngày mua, tên cửa hàng và mã hóa đơn đều có thể để sau.

## Phạm vi đã kiểm tra ngày 03/12/2026

| Phiên bản | Bằng chứng | Ý nghĩa |
|---|---|---|
| Local `AI-Improvement` từ `aws` tại `fbba58a` | Trong container API, `GET /api/v1/readyz` trả 200. Khi gọi ẩn danh, `POST /api/v1/ai/parse-activity` trả 401 còn `POST /api/v1/ai/realtime/client-secret` trả 404. | Bản Docker có AI tạo hoạt động, chép lời, đọc và chia hóa đơn qua HTTP. |
| `feature/ai-agent-workflows` tại `7c36558` | Đọc mã nguồn theo commit và chạy riêng các hàm nhận diện tiếng Việt, khởi tạo workflow. Nhánh có endpoint cấp client secret, WebRTC, dock hội thoại và hai màn hình bản nháp. | Đây là nơi tái hiện logic hỏi lại. Các kết quả về hàm cục bộ chỉ mô tả nhánh xử lý đó. |

Chưa có bản ghi hội thoại thực, số đo p95 của provider hay profile trình duyệt trên điện thoại. Các vòng gọi dưới đây có thể xác định từ mã nguồn. Mức đóng góp của từng vòng vào độ trễ và giật giao diện cần đo ở giai đoạn đầu.

## Trạng thái triển khai ở mốc panel trước khi hợp nhất giao diện voice

- Hai điểm vào chính đã dùng panel chung cho **tạo hoạt động** và **thêm hóa đơn chia đều**. Panel giữ transcript và bản nháp trong phiên, cho sửa tiền/người trả/thành viên, và chuyển sang biểu mẫu chi tiết khi cần nhiều hóa đơn hoặc chia theo món.
- Đường đang triển khai dùng Realtime WebRTC cho **chép lời** tùy chọn, với `MediaRecorder` và HTTP làm đường dự phòng. Transcript đã chốt và văn bản đều đi qua một lần trích xuất có schema tại `POST /api/v1/ai/turn`. Các quyết định về trường cần hỏi, phần chia và xác nhận chạy trong ứng dụng. Sơ đồ audio trực tiếp ở phần I là phương án cần so bằng fixture để quyết định có thay extractor bằng tool call trên data channel hay không.
- Cấu hình `OPENAI_REALTIME_ENABLED=true` phía API bật cấp client secret Realtime. Panel chép lời dùng `/api/v1/ai/realtime/transcription-secret`, trợ lý hội thoại từ `7c36558` dùng `/api/v1/ai/realtime/client-secret`. Khi tắt, người dùng vẫn ghi âm và chép lời qua HTTP. AWS đọc cờ từ secret tích hợp. API ghi dùng migration `20261203093000_ai_mutation` để lưu kết quả theo khóa xác nhận.
- Docker đã áp dụng migration và vượt qua readiness. 20 test qua với PostgreSQL tạm. Kiểm tra Chrome ở kích thước mobile đã đi qua ghi âm dự phòng, transcript, thu gọn/khôi phục, kết quả OCR đến muộn, sửa người trả, chia đúng tới từng đồng và retry khi mất ACK. Lượt trích xuất tiếng Việt qua provider thật và chép lời WebRTC bằng audio tổng hợp cũng đã có kết quả.
- Số đo p95 trên cohort và các workflow agent mở rộng thuộc các mốc sau. Các endpoint Zalo, quyết toán và VietQR chạy qua luồng nghiệp vụ hiện có.

## Điều tra luồng hiện tại

### Agent Realtime

1. **Mở phiên.** Dock tự kết nối khi mount. Trình duyệt lần lượt xin client secret qua API, xin quyền mic, trao đổi SDP rồi gửi cấu hình phiên và yêu cầu tạo lời chào. Snapshot ban đầu chứa danh sách hoạt động cùng tiêu đề, ID, mã hóa đơn. Danh sách thành viên của hoạt động đang chọn lại thiếu trong snapshot này. Lời chào chiếm một lượt phản hồi ngay cả khi người dùng đã biết mình muốn làm gì. [Kết nối và tạo phiên](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L467-L489)
2. **Hai nơi quyết định câu hỏi tiếp theo.** Semantic VAD bật tự sinh phản hồi và model được gọi tool. Đồng thời, khi transcript hoàn tất, client dùng `infer()` để mở workflow, có thể hủy phản hồi hiện tại rồi gọi `speak()` để tạo phản hồi mới. Nếu còn tác vụ, client dùng `missing.slice(1)` mỗi khi nhận câu trả lời, bất kể câu đó bổ sung trường nào. Mở lại cùng workflow cũng khởi tạo danh sách thiếu từ đầu. Prompt đã dặn bỏ qua dữ liệu có sẵn, nhưng danh sách cứng vẫn chứa “Thời gian nếu có” khi tạo hoạt động và “Nội dung nhắc” khi nhắc nợ. [Danh sách trường](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L216-L228) · [Xử lý lượt nói](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L489-L555)
3. **Transcript có dữ liệu nhưng biến mất.** Mỗi delta lời người dùng thay thế trường transcript trên bản nháp ở cấp `App`. Sự kiện hoàn tất đặt trường về chuỗi rỗng dù đã nhận đủ câu. Delta lời agent chỉ đổi trạng thái sang “đang nói”. Vì vậy người dùng khó phát hiện một số tiền bị nghe sai, đặc biệt khi trình duyệt chặn phát audio. Dock đã có sáu trạng thái kết nối/âm thanh, nhưng dùng cả trường lỗi để hiện “đang xử lý”. Một cập nhật transcript có thể khiến cây giao diện chứa cả workspace render lại. Dock hiện/ẩn còn thêm hoặc bỏ khoảng trống 250 px. Đây là hai vị trí cụ thể cần profile. [Sự kiện transcript](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L492-L530) · [Cập nhật bản nháp](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/App.tsx#L819-L849)
4. **Ghi dữ liệu.** Tool đề xuất giữ một payload chờ duyệt ở client. Sau xác nhận, handler trong `App` gọi API nghiệp vụ rồi `loadWorkspace()`. Tạo hoạt động có thể tạo từng người tuần tự và sinh UUID mới mỗi lần thực thi. Trên nhánh nền, API tạo hoạt động đã có transaction cho hoạt động và hóa đơn, nhưng chưa sử dụng `clientRequestId` để xử lý retry. Cần phân biệt “đã ghi nhưng tải lại lỗi” với “ghi thất bại” để nút thử lại làm đúng việc. [Thực thi tool](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/App.tsx#L753-L817) · [API tạo hoạt động](apps/api/src/routes/activities.ts)

**Tái hiện độc lập với model.** Cùng một bản mã `7c36558`, chạy các hàm của dock với transcript cố định cho kết quả sau. Có thể dùng ngay các câu này làm ca hồi quy. [Hàm nhận diện](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L13-L61)

| Đầu vào | Kết quả quan sát được | Hành vi cần đạt |
|---|---|---|
| “Tạo chuyến Đà Lạt cùng Lan và Bình” | Nhận diện đúng `create_activity`, nhưng `workflowFor` vẫn trả câu đầu “Tôi cần biết: Tên hoạt động.” | Điền tiêu đề và cả hai tên trước khi tính phần còn thiếu. |
| “Thêm hóa đơn” | `infer` không trả workflow. Cách bỏ dấu hiện tại giữ chữ “đ”, regex chờ `don`. | Mở thêm hóa đơn và dùng hoạt động đang xem nếu phù hợp. |
| “Đồng ý” / “Xác nhận” | Hàm xác nhận lần lượt trả `false` / `true`. | Cả hai duyệt đúng đề xuất đang hiển thị. |
| “Không, sửa người trả thành Lan” | Hàm hủy trả `true` cho cả câu. | Sửa người trả, giữ hóa đơn và yêu cầu duyệt phiên bản vừa sửa. |

### Tạo hoạt động, OCR và chia tiền trên nhánh đang chạy

| Đường đi | Phát hiện và tác động |
|---|---|
| Tổng quan → giọng nói → tạo hoạt động | Ô “Văn bản AI ghi nhận tức thì” khởi tạo bằng câu mẫu. Mic thật ở modal tạo hoạt động dùng `MediaRecorder`, chỉ nối chữ vào ô mô tả sau khi dừng, tải âm thanh và nhận kết quả. Hai điểm vào trông như cùng một tính năng nhưng phản hồi khác nhau. [Tổng quan](apps/web/app/paymates-ui/screens/OverviewScreen.tsx) · [Modal tạo hoạt động](apps/web/app/paymates-ui/components/AiCreateActivityModal.tsx) |
| Mô tả + ảnh → bản nháp | Client đã chạy parse và OCR các ảnh song song. Với yêu cầu chỉ có ảnh, client vẫn gọi parse một câu chung. `Promise.all` khiến một ảnh lỗi chặn cả bản xem trước. Thiếu người trả có thể khớp thành viên đầu tiên, còn số tiền dương dưới 1.000 ₫ bị nâng lên 1.000 ₫. Những giá trị này ảnh hưởng trực tiếp số nợ. [Ghép kết quả parse và OCR](apps/web/app/paymates-ui/components/AiCreateActivityModal.tsx) |
| Hóa đơn nói → bản nháp → chia | Chép lời và parse nội dung là hai request nối tiếp. Transcript đã có sau request đầu nhưng UI chờ request thứ hai. Chia đều đã thực hiện tại client. Với chia tùy chỉnh, kết quả model có thể chứa cảnh báo chưa hiện trên màn hình. Modal gọi callback lưu rồi đóng ngay dù request còn chạy. [Modal hóa đơn](apps/web/app/paymates-ui/components/OcrAddInvoiceModal.tsx) · [Lưu hóa đơn](apps/web/app/paymates-ui/App.tsx) |
| API và các tính năng kề bên | Các route HTTP xác thực actor rồi gọi provider. Local gọi trực tiếp, đường AWS đi qua Lambda tích hợp, có timeout 20 giây ở lần fetch ra provider và giới hạn upload 4 MiB. Màn nhóm còn có thao tác tách thông tin liên hệ chỉ hiện thông báo “chưa cấu hình API key” cố định. Nên hiển thị đúng khả năng của phiên khi chuyển người dùng từ agent sang form. [AI routes](apps/api/src/routes/ai.ts) · [Transport](apps/api/src/integrations/transport.ts) · [Màn nhóm](apps/web/app/paymates-ui/screens/GroupsScreen.tsx) |

## I. Tối ưu AI orchestration

### 1. Đường xử lý một lượt và quyền quyết định

Đề xuất cho lát cắt đầu tiên là giữ WebRTC và các API nghiệp vụ hiện có. Một bộ điều phối TypeScript trong trình duyệt quản lý lượt hội thoại và phiên bản bản nháp, kể cả khi người dùng chuyển sang gõ. Model đọc yêu cầu tiếng Việt và đề xuất thay đổi có cấu trúc. Hono xác thực actor, kiểm tra dữ liệu và thực thi lệnh ghi. Quyết định triển khai này tận dụng data channel đang có và tránh thêm một network hop cho mỗi delta. Phần ghi vẫn hoạt động đúng khi trình duyệt cũ hoặc gửi lại cùng request.

| Thành phần | Input → output | Quy tắc |
|---|---|---|
| Adapter Realtime trong dock | Sự kiện WebRTC → sự kiện phiên, lượt, audio, transcript và tool | Gắn thế hệ kết nối. Khi phiên đã đóng, callback đến muộn chỉ được phép giải phóng tài nguyên. |
| Model | Nội dung lượt + ngữ cảnh tác vụ → patch theo schema | Trích xuất nhiều trường trong một lượt. ID phải khớp tập ứng viên. Model có thể trả tên chưa phân giải. |
| Reducer của workflow | Patch, sửa tay, kết quả OCR → draft có revision + quyết định tiếp theo | Hàm thuần tính thiếu/mơ hồ từ **draft sau khi merge**. Một quyết định có thể hiển thị bằng chữ ngay và phát thành tiếng sau. |
| API nghiệp vụ | Đề xuất đã xác nhận + khóa retry → kết quả miền | Kiểm tra actor, membership, trạng thái mục tiêu và số tiền trong request. Kết quả xác định UI được báo thành công hay cần đối soát. |

**Luồng voice đề xuất.** Giữ VAD để xác định ranh giới câu. Đặt `create_response: false` và `interrupt_response: false` để bộ điều phối sở hữu việc tạo/hủy phản hồi. Khi audio item được commit, gắn `turnId` và cho chạy đúng một lần trích xuất từ audio trên phiên Realtime. Transcript đầu vào hoàn tất độc lập, dùng để hiển thị và cho phép sửa. Cách này tránh buộc model chờ thêm một lần ASR mới bắt đầu hiểu câu. Với lệnh xác nhận bằng giọng nói, chỉ thực thi sau khi có lời cuối của người dùng, đề xuất đang hiển thị và ý định duyệt rõ ràng. Khi câu có cả ý sửa, xử lý sửa trước. Cần thử nghiệm trên phiên thật để so độ chính xác tên và tiền của hướng audio trực tiếp với parse từ transcript đã chốt. [OpenAI Realtime conversations](https://developers.openai.com/api/docs/guides/realtime-conversations)

```mermaid
sequenceDiagram
    participant U as Người dùng
    participant C as Bộ điều phối + UI
    participant M as Realtime
    participant A as API PayMates
    U->>M: Nói yêu cầu
    M-->>C: Audio item committed
    C->>M: response.create cho lượt, yêu cầu patch
    M-->>C: Tool arguments hoàn chỉnh, call_id
    C->>C: Validate, merge, resolve ID, tính blockers
    C-->>M: function_call_output cùng call_id
    C-->>U: Hiện draft hoặc lựa chọn còn thiếu
    opt Người dùng bật phản hồi giọng nói
        C->>M: Một lượt phát lời theo quyết định đã có
    end
    U->>C: Duyệt phiên bản đang thấy
    C->>A: Lệnh nghiệp vụ + idempotency key
    A-->>C: ID tài nguyên và kết quả ghi
    C-->>U: Đã lưu, mở đúng hóa đơn
```

Một lượt trích xuất chỉ được có một response đang hoạt động cho mục đích đó. Tool output trả về đúng `call_id`; số lần tiếp tục sau tool được đếm riêng với số lượt người dùng. Ở chế độ chữ, hiển thị câu hỏi từ validator hoặc thẻ duyệt ngay khi có patch hợp lệ. Ở chế độ nói, cho phép tối đa một lượt phát lời sau quyết định, khóa tool trong lượt phát này. Nếu nhận JSON lỗi, thử sửa schema một lần rồi giữ draft và mở trình sửa trực tiếp. Khi người dùng chen lời, hủy generation đang chạy, xóa audio chưa phát trong buffer WebRTC, đánh dấu phản hồi bị ngắt và bỏ patch chưa áp dụng của lượt cũ. Một lệnh DB đã gửi cần được tra kết quả riêng.

### 2. Hợp đồng tool, ngữ cảnh và chính sách hỏi lại

**Thay đổi ở tool hiện tại.** Gộp thao tác mở màn hình và cập nhật draft cho hai intent đầu. Hiện `open_action_surface` reset checklist và `update_workflow_draft` nhận mảng `{label,value}`, nên không thể kiểm tra kiểu tiền hoặc nguồn của tên người. Thay bằng tool hẹp cho từng intent, ví dụ `patch_invoice_draft`. Tool chỉ tạo patch. Quyền gọi API ghi đi qua nhánh xác nhận của ứng dụng. Tái sử dụng định dạng có schema ở endpoint parse HTTP và cùng một validator runtime khi nhận kết quả Realtime. [Tool hiện tại](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L64-L71) · [Schema parse HTTP](apps/api/src/ai/openai.ts)

Ví dụ arguments cho câu “Không, sửa người trả thành Bình”. Đây là hợp đồng đề xuất cho tool. Bộ điều phối gắn `turnId`, `baseRevision` và ngữ cảnh tin cậy từ lúc phát request.

```json
{
  "intent": "add_invoice",
  "changes": [
    { "field": "payer", "op": "set", "mention": "Bình" }
  ]
}
```

Schema dùng union theo `field` và `op`, từ chối thuộc tính lạ. `amountVnd.set` nhận số nguyên dương trong miền DB, `payer.set` nhận tên hoặc ID ứng viên, `participants.replace` nhận danh sách, `merchant.clear` xóa giá trị tùy chọn. Bỏ trường khỏi patch nghĩa là giữ nguyên. Giá trị “chưa biết” là trạng thái của draft. Cần giữ riêng tổng đọc trên hóa đơn và tổng các món để phát hiện lệch. API trả lỗi xác định được theo trường, chẳng hạn `AMBIGUOUS_MEMBER` kèm ứng viên hoặc `TOTAL_MISMATCH` kèm chênh lệch. UI render nút chọn hoặc ô chỉnh từ mã lỗi.

**Hợp nhất và phân giải.** Mỗi trường giữ giá trị, nguồn (`voice | typed | picker | ocr | context`) và revision lần sửa. Một lượt mới được phép sửa nhiều trường đã có nếu người dùng chủ động yêu cầu. OCR hoặc tool đến trễ chỉ cập nhật trường chưa đổi từ `baseRevision`; kết quả xung đột được đưa vào mục cần duyệt. Patch đổi hoạt động buộc phân giải lại các ID người và hóa đơn phụ thuộc. Khi đổi payer, giữ nguyên amount và người tham gia. Tăng revision đúng một lần cho một nhóm thay đổi thực sự, hủy đề xuất cũ và khử trùng theo `call_id` trước khi merge.

**Context cấp cho model.** Gửi intent hiện hành, draft, blocker, màn hình, mục tiêu được chọn và danh sách ID–tên của thành viên còn hiệu lực trong hoạt động đó. Chỉ bổ sung hóa đơn/nhóm khi cần tìm một mục tiêu khác. Không đưa số tài khoản, điện thoại, token hoặc toàn bộ workspace vào prompt để phân giải tên. Bắt đầu bằng tên chính xác, alias và chuẩn hóa chữ hoa, dấu, `đ/Đ`. “Mình” quy về actor; tên trùng còn hai ID thì trả cả hai ứng viên. Đối chiếu “trăm tám lăm nghìn”, “185k”, “1,2 triệu” bằng fixture tiếng Việt và giữ câu gốc cho người dùng so lại. Quyết định mơ hồ dựa trên số ứng viên, trường bắt buộc và mâu thuẫn dữ liệu; điểm tự tin do model tự khai không đủ căn cứ để ghi tiền.

| Workflow | Điều kiện đủ để duyệt | Một lượt làm rõ có ích |
|---|---|---|
| Tạo/sửa hoạt động | Tạo có tên và danh sách thành viên theo lựa chọn. Sửa có ID hoạt động và trường đổi. Thời gian, mô tả là tùy chọn. | Hai hoạt động cùng tên hoặc hai thành viên cùng khớp. Chọn bằng ID ngay trên thẻ. |
| Thêm/sửa hóa đơn | Có đích, số tiền, người trả, phạm vi chia rõ và tiêu đề hiển thị được. Giữ giá trị chưa đổi khi sửa. | Thiếu payer thì hỏi payer; “chia đều cả nhóm” đã xác định tập người nếu nhóm hiện hành rõ. Với cập nhật hóa đơn đã lưu, route PATCH hiện chưa ghi `payerId`; chỉ mở sửa trường này khi API và kiểm tra membership tương ứng đã hỗ trợ. [Receipt routes](apps/api/src/routes/receipts.ts) |
| Chia tiền/làm rõ | Mỗi dòng có tập người hợp lệ, tổng món khớp tổng hóa đơn hoặc người dùng chọn chia theo tổng hợp lệ. | Chỉ ra món còn thiếu hoặc chênh lệch cụ thể. Không yêu cầu đọc lại ảnh. |
| Quyết toán/nhắc Zalo | Lấy số dư hoặc đích nhận mới nhất từ API. Hiện khoản, người/nhóm và nội dung trước khi duyệt. | Hỏi chọn đích khi còn nhiều kết quả. Dùng nội dung nhắc mặc định khi người dùng chưa yêu cầu tùy biến. |

Sau mỗi merge, chọn theo thứ tự: xung đột làm đổi tiền/đối tượng → trường bắt buộc thiếu → đề xuất duyệt. Nhớ câu hỏi theo `(workflowId, field, candidateIds, relevantValues)`. Khi câu trả lời chưa giải quyết blocker cũ, giữ ngữ cảnh và chuyển sang nút chọn hoặc chỉnh trực tiếp. Nếu đã chọn chia đều hoặc “chỉ lưu”, bỏ lời nhắc chọn lại cách chia sau OCR. Giới hạn này giữ được trường hợp phải hỏi lần hai khi người dùng thực sự thay đổi mục tiêu.

**Bốn tình huống tranh chấp cần replay trước khi nối mic thật**

| Thứ tự sự kiện | Kết quả reducer phải trả |
|---|---|
| `arguments.done(c7)` rồi `output_item.done(c7)` cùng chứa một tool call | Ghi nhận `call_id` trước khi chạy effect. Trả kết quả tool một lần, tăng revision một lần. Fragment chưa parse đủ không được dispatch. |
| Người dùng đang thấy proposal v4, bắt đầu nói “đồng ý”, rồi sửa payer bằng picker trước lúc ASR final | Gắn v4 vào lượt xác nhận lúc bắt đầu. Khi final đến, v5 đang hiển thị nên yêu cầu duyệt v5. Tool của model đơn độc không tạo sự kiện xác nhận của người dùng. |
| OCR A và B chạy song song, B lỗi, người dùng sửa tổng A rồi retry B | Mỗi ảnh có attachment ID và attempt riêng. Giữ sửa tay của A. Kết quả B chỉ tác động đến B, không reparse A hoặc reset thẻ. |
| Người dùng nói “không, Bình mới là người trả” khi v4 đang chờ | Ưu tiên patch sửa. Chỉ phân loại hủy khi toàn câu thể hiện hủy đề xuất. Giữ các trường khác và tạo thẻ mới sau khi Bình đã được phân giải. |

### 3. Nhất quán giao dịch và retry

**Một xác nhận áp dụng cho đúng payload.** Thẻ duyệt giữ `proposalId`, `revision`, payload chuẩn hóa và trạng thái. Click và voice gọi cùng handler, chỉ nhận ở `awaiting_confirmation`. Sau khi sửa, thẻ mới có revision/key mới. API hiện hữu nhận thêm khóa tùy chọn để tương thích với form cũ. Trên server, unique key theo `(actorId, operation, idempotencyKey)`, kèm hash payload và ID kết quả. Cùng khóa/cùng hash trả lại kết quả trước, cùng khóa/khác hash trả 409. Kiểm tra quyền kể cả khi đọc kết quả đã có. Thêm schema bằng Prisma migration trong repo theo đường deploy hiện tại. [Schema](apps/api/prisma/schema.prisma) · [Runner migration](apps/api/src/migrate.ts)

Với tạo hoạt động/hóa đơn, insert khóa và ghi dữ liệu trong cùng transaction. Nếu hai request tranh cùng khóa, xử lý xung đột ở ngoài transaction đã rollback, đọc lại kết quả committed. Khi tạo hoạt động có người mới, gom cả bước resolve/create người vào transaction hoặc tái sử dụng ID người đã tạo nếu retry. Sau timeout, gửi lại **cùng khóa**. Nếu chỉ refresh summary lỗi, giữ ID hóa đơn, hiển thị “Đã lưu · Tải lại số dư” và retry GET. Với Zalo, lưu ý định gửi trước khi gọi dịch vụ ngoài. Nếu đã gửi request nhưng mất ACK, lưu trạng thái chưa xác định và chỉ đối soát hoặc cho người dùng quyết định gửi lại. Unique key trong PostgreSQL chỉ chặn gửi lặp từ PayMates trong các trạng thái đã biết.

Sửa hợp đồng kết quả ở `handleAgentAction` trước khi bật settlement/reminder. Trong snapshot agent, `handleSendZaloReminder` trả `false` khi lỗi, còn caller vẫn đi đến `{ok:true}`; `handleMarkMemberPaid` bắt lỗi rồi return. Adapter ghi cần trả kết quả phân biệt `committed(resourceId)`, `rejected(code)`, `unknown(requestId)`. Chỉ chuyển UI sang “Đã gửi/Đã lưu” trên kết quả committed của đúng hành động. [Handler nghiệp vụ](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/App.tsx#L498-L549) · [Caller](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/App.tsx#L799-L817)

### 4. Đường găng latency và eval cho AI

| Tác vụ | Đường găng cần đo | Can thiệp đầu tiên |
|---|---|---|
| Kết nối lạnh | Tap → quyền mic, secret → SDP → data channel và session sẵn sàng | Chỉ khởi tạo khi người dùng mở voice. Có thể xin mic và secret song song sau thao tác đó. Xử lý từ chối, hết hạn và cleanup cả hai nhánh. Tách thời gian chờ người dùng cấp quyền khỏi latency mạng. |
| Voice đã kết nối | Hết lời → VAD commit → tool hoàn tất → resolve/validate → thẻ duyệt được vẽ | Loại generation và lời chào thừa. Transcript, parse và audio có thể chồng lấn. Đo thời gian wall-clock cùng lượt, không cộng p95 từng stage. |
| HTTP voice/ảnh | Stop → upload → ASR → parse, hoặc từng ảnh → OCR → review | Hiện transcript ngay khi có. Với chỉ ảnh, bỏ parse câu chung. Với nhiều ảnh, giới hạn số request đồng thời, phát kết quả từng ảnh và chỉ retry ảnh lỗi. Cấu hình concurrency bằng phép đo latency/429 trên tập 1, 2, 5 ảnh. |
| Ghi | Duyệt → API transaction → kết quả → cập nhật summary | Đưa kết quả ghi lên thẻ trước khi refresh đúng activity. Tách lỗi provider, lỗi schema, xung đột revision và lỗi refresh để retry đúng bước. |

**Ngân sách cho một tác vụ.** Với câu đủ dữ liệu ở phiên ấm, đường cơ sở đề xuất là 1 lần trích xuất, 0 lần hỏi, tối đa 1 lần sinh lời đọc kết quả và 1 mutation sau duyệt. Khi người dùng chọn thành viên bằng nút hoặc thay số tiền, thao tác này cần 0 lần trích xuất. Đếm riêng token/audio input-output và thời lượng cho lượt bị hủy. So chi phí trên số tác vụ hoàn tất, đồng thời báo tỷ lệ bỏ dở để tránh một biến thể trông rẻ chỉ vì người dùng thoát sớm. Nếu provider timeout, giữ transcript/ảnh và draft, hiện nhập tay hoặc retry bước đọc. Nếu tool đã xong mà audio chậm, thẻ duyệt vẫn dùng được.

**Thiết kế thí nghiệm.** Dựng corpus phiên bản hóa gồm audio tiếng Việt, transcript chuẩn, snapshot workspace giả lập, patch đúng, blocker được phép hỏi và kết quả cuối. Phân tầng theo giọng vùng miền, tiếng ồn, tên trùng, dấu/đ, người dùng nói nhiều trường trong một lượt, sửa giữa câu, hai ảnh một ảnh lỗi, và tác vụ đã đủ dữ liệu. Chạy theo ba tầng: (1) transcript chuẩn → patch để cô lập lỗi hiểu; (2) audio → transcript/patch để bắt lỗi ASR, tên và tiền; (3) replay tool/draft → UI/API để bắt lỗi điều phối. Với mô hình audio trực tiếp, chấm patch trực tiếp theo audio chuẩn, vì transcript hiển thị có thể khác cách model hiểu lời.

Đo exact match của amount VND và ID payer, F1 tập participant, tỷ lệ hỏi thừa trên ca đã đủ dữ liệu, tỷ lệ **bỏ sót** câu cần hỏi ở ca mơ hồ, số lượt đến duyệt, mutation sai/trùng và chi phí provider trên mỗi tác vụ thành công. Tách một lần xác nhận ghi khỏi số câu làm rõ. So sánh theo cặp trên cùng fixture, cố định prompt/schema/model/thiết bị và ghi phiên bản vào trace. Chạy lặp các ca qua provider, báo số mẫu và khoảng bất định thay vì chọn lần nhanh nhất. Thứ tự ablation: baseline → một bộ điều phối → context thu gọn → đổi cấu hình model nếu vẫn chậm. Chỉ chấp nhận biến thể nhanh hơn khi độ chính xác tiền/ID và tỷ lệ hoàn thành đạt ngưỡng.

## II. Tối ưu UI/UX AI cho người dùng

### 1. Một panel, ba loại trạng thái

Đặt transcript, bản nháp và hành động chính trong cùng panel. Desktop đặt cạnh hoạt động hiện tại. Mobile dùng bottom sheet gồm header, vùng nội dung cuộn và composer ở chân. Thu gọn chỉ đổi cách hiển thị. Kết thúc phiên mới dừng mic, đóng peer/data channel và xóa lịch sử trong bộ nhớ. Giữ lựa chọn dùng mic hiển thị rõ khi panel thu gọn; người dùng có thể tắt mic tại đó. Chuyển sang nhập chữ giữ cùng draft và tắt thu âm.

| Trục trạng thái | Sự kiện có thẩm quyền | Hiển thị và hành động |
|---|---|---|
| Kết nối/thiết bị | User tap, mic granted/denied, channel open, xác nhận cấu hình phiên, connection lost, playback blocked | Xin quyền → sẵn sàng hoặc hiện “Nhập bằng chữ / Thử lại mic”. Khi autoplay bị chặn, hiển thị transcript và nút bật tiếng. |
| Lượt nói | Speech started/stopped, transcript partial/final, tool đang chạy, audio phát/dừng hoặc bị ngắt | “Đang nghe”, “Đang hiểu yêu cầu”, “PayMates đang nói”. Theo dõi playback thật để biết AI còn nói dù transcript đã xong. Cho ngắt lời hoặc gõ tiếp. |
| Nghiệp vụ | Draft thay đổi, validator trả blocker, proposal tạo, ACK ghi, lỗi hoặc mất ACK | Thẻ đổi từ bản nháp sang chọn người, duyệt, đang lưu, đã lưu hoặc kiểm tra kết quả. Khi có blocker, focus vào đúng trường. Khi ghi, khóa nút gửi lần nữa. |

Bên trong panel, lỗi mic chỉ ảnh hưởng đường voice. Lỗi OCR gắn vào ảnh lỗi. Mất mạng sau khi đã duyệt được hiển thị cạnh hóa đơn chờ đối soát. Người dùng có thể đọc lại hội thoại trong cả ba tình huống.

### 2. Ghép transcript và đồng bộ với bản nháp

Dùng adapter chuẩn hóa sự kiện hiện có thành message gồm `sessionEpoch, itemId, contentIndex, role, order, text, status`. Gắn `responseId` cho lời agent và `turnId` cho thao tác nghiệp vụ. Transcript là dữ liệu trình bày, draft là dữ liệu người dùng chuẩn bị ghi. Bấm sửa nội dung đã nghe tạo revision mới và ghi rõ “Đã chỉnh sửa”; giữ câu nguồn trong phiên để so sánh số tiền/tên. [Handler hiện tại](https://github.com/CaoKiet251/PayMates/blob/7c36558/apps/web/app/paymates-ui/agent/AiAgentDock.tsx#L489-L535) · [Realtime transcription](https://developers.openai.com/api/docs/guides/realtime-transcription)

| Sự kiện | Cập nhật | Trường hợp biên |
|---|---|---|
| Input delta / output audio transcript delta | Tìm dòng theo khóa item/phần nội dung, nối delta theo dạng dữ liệu của model, gán đúng vai. | Dedupe theo event ID khi có. Hai delta cùng chữ có thể là lời nói lặp hợp lệ. |
| Input completed / output transcript done | Thay phần tạm bằng câu hoàn chỉnh tại cùng dòng, đánh dấu final, flush ngay. | Final đến trước lần vẽ đầu vẫn tạo dòng. Delta trễ sau final không được nối thêm. Xếp thứ tự theo item của cuộc hội thoại, không theo thời điểm ASR chốt. |
| Barge-in / session đóng | Đánh dấu lượt agent bị ngắt. Hiển thị phần đã nghe khi xác định được ranh giới phát; nếu thiếu mốc, ghi rõ câu bị ngắt. | Tăng epoch khi kết nối lại. Chặn callback phiên cũ làm mất lời hoặc thay đổi proposal mới. |
| Người dùng chọn ứng viên hoặc sửa số | Dispatch patch ngay và vẽ lại đúng trường, cập nhật phần chia/ảnh hưởng, vô hiệu nút duyệt cũ. | Nếu kết quả OCR/AI đến muộn, áp dụng quy tắc revision ở phần I. Câu đã nói xong không bị xóa khi draft thay đổi. |

**Trace nghiệm thu xuyên hai phần.** Agent nhận “Cà phê 185 nghìn, Lan trả, chia ba cho Lan, Bình và mình” khi đang ở một hoạt động có đúng các thành viên đó. UI để một dòng **Bạn** từ partial đến final. Tool trả một patch, validator cho duyệt ngay. Thẻ hiện 185.000 ₫ và ba phần **61.667, 61.667, 61.666 ₫**, phân phần dư theo thứ tự person ID như backend. Người dùng chạm đổi payer sang Bình trong lúc lời đọc bản nháp cũ đang phát. UI dừng lời cũ, giữ tổng và participant, cập nhật revision. Xác nhận muộn của bản cũ không tạo hóa đơn. Duyệt bản mới ghi một lần và trả ID để mở chi tiết. Đối chiếu với phép chia đang dùng trong [settlements.ts](apps/api/src/routes/settlements.ts).

### 3. Giới hạn render, điều khiển input và khả năng tiếp cận

- **Ranh giới React.** Đặt phần sở hữu kết nối và buffer trong cây agent ổn định qua chuyển màn hình. Giữ buffer delta trong ref theo item, lên lịch tối đa một `requestAnimationFrame` đang chờ. Mỗi lần flush chỉ publish snapshot của dòng đang thay đổi. Sự kiện final hoặc lỗi flush ngay, hủy callback dư. Chỉ gửi patch nghiệp vụ đã validate lên vùng review. `App` nhận thay đổi khi điều hướng/lưu. Dùng key ổn định theo item và field để focus, con trỏ nhập tiền và vị trí cuộn không bị reset.
- **Layout mobile.** Bỏ spacer 250 px đang đi cùng dock fixed. Dùng grid ba hàng với vùng transcript `minmax(0, 1fr)`, composer theo chiều cao bàn phím và safe area. Dùng transition trên transform/opacity khi mở sheet. Avatar có kích thước cố định. Đo frame và layout shift khi bàn phím mở, vào review và đổi trạng thái liên tiếp trước khi quyết định tối ưu ảnh hay bỏ hiệu ứng.
- **Quyền điều khiển.** Người dùng đang ở cuối thì theo dòng mới; khi cuộn lên, giữ vị trí và hiện nút “Về tin mới”. Dùng vùng thông báo lịch sự cho câu đã chốt/trạng thái quan trọng. Giữ delta ngoài live region. Focus về nút mở khi đóng panel, hỗ trợ bàn phím, giảm chuyển động, phân biệt nghe/nói bằng cả chữ và biểu tượng. Với thao tác ghi, thẻ duyệt nêu đối tượng, tổng tiền và thay đổi cụ thể.
- **Vòng đời bất đồng bộ.** Mỗi session/request media có cleanup. Nếu đóng khi đang xin quyền, dừng track ngay khi promise cũ resolve. Hủy fetch local hoặc bỏ kết quả stale theo epoch, thu hồi object URL khi thay ảnh. Khi người dùng đang gõ trên điện thoại bằng IME, trì hoãn cập nhật model đè lên trường đang compose. Sau save lỗi, giữ draft, focus và vùng cuộn để sửa/thử lại.

### 4. Đo độ mượt và khả năng hoàn thành tác vụ

Đặt `performance.mark` ở tap, VAD commit, transcript đầu/cuối, tool hoàn tất, patch accepted, API ACK và commit của thẻ duyệt. Đo riêng `stop → draft visible`, `edit → updated preview`, `confirm → resource visible`. Dùng clock đơn điệu trên cùng client; nối spans backend bằng request ID và chỉ so duration trong từng process. React commit khác thời điểm pixel đã hiển thị, vì vậy đối chiếu với frame/screenshot trong Performance trace khi kiểm tra mục tiêu input-to-paint.

Bọc riêng `Transcript`, `DraftReview` và vùng workspace bằng React Profiler trên build có profiling. Phát lại một lượt dài với các kích cỡ delta đã ghi từ fixture, xen tap mic, gõ số tiền và scroll ngược. So commit count, `actualDuration`, long task, frame rớt và layout shift của từng vùng trước/sau. Kiểm chứng trên Chrome Android tầm trung, Safari iOS với bàn phím mở và Firefox Ogg/Opus. Báo cả số lần người thử phải nói lại, thời gian tìm/sửa payer và tỷ lệ lưu đúng sau khi chỉnh. [React Profiler](https://react.dev/reference/react/Profiler)

## Thứ tự tích hợp và điều kiện phát hành

| Mốc | Thay đổi bàn giao | Điều kiện qua mốc |
|---|---|---|
| 0 · Baseline | Trên nền `fbba58a`, port phần cấp secret, allowlist Lambda, cấu hình Realtime và agent từ `7c36558` sau cờ tính năng. Giữ các route VietQR/Zalo đang hoạt động. Thu trace bộ ca gốc ở Docker và AWS, tách cold/warm. | Phát lại được bốn lỗi nhận diện ở trên, có số đo trước sửa và luồng HTTP khi tắt cờ. |
| 1 · Tạo hoạt động và thêm hóa đơn chia đều | Cùng reducer, schema patch, transcript hai vai, thẻ sửa/duyệt. Bổ sung idempotency ở đường ghi của hai tác vụ. | Ca đủ dữ liệu có 0 câu làm rõ và 1 xác nhận. Ca trùng tên có 1 lượt chọn. Replay hai confirm đồng thời, mất ACK, OCR đến muộn, reconnect và ngắt lời không gây ghi trùng/sai phiên. |
| 2 · Độ trễ và UI mobile | Tối ưu theo stage chậm nhất đã đo. Phát hành nội bộ với cohort cố định, so cùng fixture và kích thước workspace. | Mục tiêu đề xuất: giảm ≥30% p95 từ hết lời đến thẻ dùng được ở phiên ấm so với baseline agent, p95 phản hồi UI cục bộ ≤100 ms. Transcript chốt một dòng đúng vai; không có workspace commit theo từng delta hay long task >50 ms do render transcript trong trace chuẩn. |
| 3 · Mở rộng nghiệp vụ | Bổ sung chia theo món, sửa/làm rõ hóa đơn rồi mới bật quyết toán và nhắc Zalo. Chạy eval âm thanh thật và transport giả cho tác vụ gửi. | Tổng phân bổ đúng tới từng đồng; mỗi lệnh duyệt có kết quả đối soát. Nếu sai payer, ghi trùng hoặc báo đã gửi khi provider lỗi, tắt riêng tác vụ và giữ form/OCR khả dụng. |

Telemetry vận hành chỉ cần ID tương quan, intent, phiên bản schema/prompt/model, stage, thời lượng, kích thước, mã lỗi và số lần retry. Dùng fixture tổng hợp hoặc bản ghi có sự đồng ý cho replay nội dung. Các ngưỡng latency ở bảng là mục tiêu thiết kế; số đo thực và profile thiết bị thuộc bàn giao mốc 0.
