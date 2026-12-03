# PayMates Agent — sử dụng toàn bộ ứng dụng qua hội thoại

Đề xuất kỹ thuật cho working tree `AI-Improvement` sau merge `cc99905`. Tài liệu này định hướng hành vi và phạm vi sản phẩm cho vòng phát triển tới.

**Người dùng giao một việc bằng lời của họ. Agent hiểu kết quả họ muốn, tìm dữ kiện còn thiếu trong PayMates, thực hiện các bước được phép và báo kết quả.** “Có thể dùng tính năng qua Agent” nghĩa là người dùng đạt cùng kết quả và nhìn thấy cùng dữ liệu như khi tự thao tác trên app. Một câu trả lời hướng dẫn bấm năm nút chưa hoàn thành yêu cầu “làm giúp tôi”. Với việc cần chọn ảnh, quét QR hoặc đăng nhập, Agent đưa người dùng thẳng đến đúng bước tương tác và tiếp tục từ kết quả đó.

## Bàn giao mốc 1

Hai điểm vào **Trợ lý AI** và **Tạo hoạt động mới với AI** mở cùng một dock. Dừng mic để nhập chữ vẫn giữ hội thoại. Phiên dùng WebRTC để nghe và đọc lời đáp, còn cả hai loại đầu vào đi qua `POST /api/v1/ai/assistant/turn`. Những thao tác thuộc các mốc sau vẫn có thể mở từ **Thao tác nâng cao** hoặc các form đang dùng. [Dock](apps/web/app/paymates-ui/agent/AssistantDock.tsx) · [Điều phối](apps/api/src/ai/assistant.ts)

Tool tạo chuẩn bị payload sau khi backend phân giải thành viên. Dock gửi tới API tạo hoạt động và chỉ hiện thẻ thành công khi nhận ID. Nếu mất ACK, nút **Kiểm tra kết quả lưu** gửi lại cùng payload và khóa theo tài khoản trong tab. Tool đọc truy vấn theo quyền workspace và dùng chung phép tính quyết toán với màn chi tiết. Phép đếm phân biệt người, số khoản và số liệu tạm tính.

Chrome và Piper đã đi qua một lượt nói tạo đúng ba người, mất phản hồi sau POST, retry cùng khóa và chuyển sang gõ để hỏi về hoạt động vừa tạo. Với cùng audio trong một lần đo, bản cũ bắt đầu phát câu xin duyệt 2,63 giây sau VAD stop. Bản mới hiện thẻ đã lưu sau 2,09 giây và bắt đầu phát câu báo thành công sau 4,55 giây. Hai lời đáp ở hai trạng thái nghiệp vụ khác nhau. Cần thêm lượt lặp để ước lượng p95.

## 1. Vì sao phiên bản trước hỏi theo kịch bản

| Quan sát trong mã nguồn | Thay đổi cần thực hiện |
|---|---|
| System prompt yêu cầu mở màn hình nghiệp vụ, điền draft và xác nhận. Tool tạo hoạt động tự sinh câu hỏi khi đã đủ trường. Các workflow khác khởi tạo một danh sách trường thiếu cố định. Kết quả tool có `speech` được chuyển thẳng sang phát âm. | Đưa các quy tắc hội thoại vào system prompt chung. Tool trả trạng thái nghiệp vụ, dữ kiện, lựa chọn và kết quả đã ghi. Model chọn bước tiếp và diễn đạt phù hợp. [AiAgentDock.tsx](apps/web/app/paymates-ui/agent/AiAgentDock.tsx) |
| Nút mở chung và nút tạo hoạt động truyền cùng tín hiệu. Ở tổng quan, state có thể giữ ID hoạt động đầu danh sách. Khi chuyển sang gõ, dock đóng và panel hiện dùng hai intent tạo hoạt động/thêm hóa đơn. | Truyền nguồn mở, tài nguyên thực sự hiển thị và cùng một session hội thoại cho voice, text, thẻ kết quả. Một yêu cầu đọc ở màn tạo vẫn được xử lý theo ý người dùng. [App.tsx](apps/web/app/paymates-ui/App.tsx) · [Intent hiện tại](apps/web/app/paymates-ui/agent/draft.ts) |
| App có API đọc/ghi chi tiết, quyết toán, QR và tích hợp Zalo. Dock chỉ đăng ký tool draft, mở màn hình, đề xuất, xác nhận và hủy. Snapshot đầu phiên chứa tên hoạt động và hóa đơn. | Dùng lại API nghiệp vụ qua các tool có schema. Bổ sung truy vấn cho câu hỏi xuyên hoạt động. Chỉ đưa dữ kiện cần cho cuộc hội thoại vào model. [API client](apps/web/app/paymates-ui/api.ts) · [Tính quyết toán](apps/api/src/routes/settlements.ts) |

### Một câu nói có thể dẫn đến các hành vi khác nhau

| Ngữ cảnh và câu nói | Quyết định mong muốn | Kết quả quan sát được |
|---|---|---|
| Phúc vừa bấm **Tạo hoạt động**, nói “Chúng tôi đi ăn chiều, tôi, Kiệt và Lâm”. | Điểm vào đã xác lập mục đích. Suy tên hoạt động, quy “tôi” về Phúc, phân giải Kiệt và Lâm rồi gọi tạo khi đủ dữ liệu. | Một hoạt động với ba người. Nếu API nhanh, có thể nói thẳng “Mình đã tạo Đi ăn chiều cho ba người rồi.” Nếu đang lưu, có thể nói “Được rồi, mình tạo hoạt động cho bạn” và hiện kết quả khi có ID. Cả hai đều đạt. |
| Cùng câu nói, nhưng Agent vừa hỏi “Hôm qua bạn làm gì trong chuyến Đà Lạt?” | Hiểu đây là câu trả lời trong mạch kể về chuyến đi. Tiếp tục trao đổi. Nếu chưa rõ người dùng muốn lưu điều gì, hỏi về ý định vào lúc cần. | Số hoạt động giữ nguyên. Các tên và bối cảnh vừa nêu vẫn dùng được ở lượt sau. |
| Sau câu trên, Phúc nói “Ừ, ghi lại bữa đó vào chuyến này, Kiệt trả 300 nghìn, chia đều ba người.” | Tra hoạt động đang nói tới, dùng ba người vừa nhắc và đưa bản chia tiền ra duyệt một lần theo chính sách khoản chi. | Một hóa đơn trong chuyến Đà Lạt sau duyệt. Ba phần 100.000 ₫. |
| Trong trợ lý chung, Phúc nói “Đi ăn chiều với Kiệt và Lâm, lập giúp mình một hoạt động”, danh bạ có hai Kiệt. | Tìm ứng viên trước khi hỏi. “Kiệt Nguyễn hay Kiệt Trần đi với bạn?” Giữ nguyên Lâm và tiêu đề khi nhận câu trả lời. | Chỉ còn quyết định mà Phúc thực sự cần đưa ra. |

**Thước đo là hoàn thành đúng ý định với ít công sức nhất.** Số lượt phù hợp phụ thuộc vào mục tiêu, ngữ cảnh và hậu quả của việc hiểu sai. Không đặt chỉ tiêu buộc Agent phải trả lời hay ghi ở lượt đầu.

## 2. System prompt và quyền quyết định

Prompt dùng trong cả voice và text có vai trò, thứ tự ưu tiên khi hiểu ngữ cảnh, mô tả công cụ và các ví dụ đối chiếu. Lời kể, câu hỏi và lệnh tạo có thể dùng cùng từ vựng. Ví dụ trong prompt cho model thấy cách phân biệt bằng ngữ cảnh lượt trước và điểm vào. Chấm theo tool, tham số, câu hỏi và kết quả dữ liệu. [System prompt](apps/api/src/ai/assistantPrompt.ts)

**Model** quyết định ý định, công cụ, thứ tự, có cần tra thêm hay hỏi, nội dung lời chào và cách diễn đạt. **Ứng dụng** xác định actor, quyền trên tài nguyên, tính hợp lệ của dữ liệu, kết quả chia tiền, điều kiện duyệt và kết quả thực thi. Prompt mô tả cách hợp tác với các quy tắc này. API thực thi chúng cho cả Agent và UI.

Ví dụ, một ý định rõ có thể dẫn đến đọc, điều hướng hoặc tạo hoạt động thuần ngay. Khi thay đổi khoản phân bổ, đánh dấu đã thu, đổi tài khoản nhận tiền hoặc gửi tin tới người khác, đề xuất ban đầu là duyệt một lần trên thay đổi cụ thể. Khi người dùng sửa số tiền hoặc người nhận, bản duyệt cũ hết hiệu lực. Các trường tùy chọn như ngày hoặc mô tả có thể để trống theo contract nghiệp vụ.

## 3. Một vòng điều phối dùng chung cho voice và text

```mermaid
flowchart TD
    U["Lời nói, văn bản, ảnh hoặc thao tác trên thẻ"] --> S["Phiên hội thoại và đối tượng đang nói tới"]
    S --> M["Model chọn bước tiếp theo"]
    M -->|Tra cứu hoặc thao tác| T["Tool có schema"]
    T --> A["Handler dùng chung với UI và API nghiệp vụ"]
    A --> R["Dữ kiện, lựa chọn, yêu cầu duyệt hoặc kết quả thực thi"]
    R --> M
    R --> V["Transcript và thẻ kết quả"]
    M -->|Trả lời hoặc hỏi khi cần| U
    V --> U
```

- **Khởi tạo phiên.** Truyền `entryIntent`, màn hình, đối tượng đang xem, tác vụ đang làm và danh sách khả năng thực sự bật cho actor. Giữ riêng đối tượng đang hiển thị, đối tượng vừa nhắc và đối tượng vừa tạo. “Chuyến đó” ưu tiên đối tượng vừa nhắc. “Chuyến tôi đang xem” dùng màn hình. ID do model cung cấp phải được kiểm tra lại.
- **Thực thi tool.** Định nghĩa mỗi khả năng bằng tên nghiệp vụ, input có schema, kết quả có kiểu và API/handler đích. Chẳng hạn `find_activities`, `get_balances`, `create_activity`, `prepare_reminder`. Dùng các hàm React/API đang có. Khi danh mục lớn lên, nạp schema theo miền tác vụ và cho phép khám phá các miền khác ngay trong phiên. Ưu tiên một vòng tool calling với một model cho bản đầu.
- **Kết quả có nghĩa rõ.** Tool đọc trả dữ kiện, phạm vi và thời điểm. Tool thao tác trả một trong `needs_input(candidates)`, `needs_approval(preview, revision)`, `committed(resourceId)`, `denied`, `failed`, `unknown(requestId)`. Adapter có thể dựng thẻ ngay. Model nhận cùng kết quả để nói hoặc làm bước tiếp. Một lượt chỉ có một nguồn phát audio. Khi bị ngắt, bỏ audio cũ và đối soát riêng request đã gửi.
- **Chống ghi trùng.** Gắn tool call với turn, revision, payload và request ID. Retry cùng thao tác dùng cùng khóa. Tận dụng `runAiMutation` cho các đường đã hỗ trợ. Với Zalo nhóm, dùng trạng thái giao nhận, `previewHash` và `requestId` sẵn có. Khi gửi một phần hoặc mất phản hồi, lưu kết quả từng bước và chỉ tiếp tục phần còn lại sau đối soát. [Idempotency](apps/api/src/lib/ai-mutation.ts) · [Zalo nhóm](apps/api/src/routes/zalo-groups.ts)
- **Tác vụ nhiều bước.** “Xem chuyến Đà Lạt còn ai chưa trả rồi nhắc họ giúp mình” → tìm chuyến → lấy số dư mới → chọn kênh và người nhận hợp lệ → cho duyệt nội dung một lần → gửi → báo số người gửi được và trường hợp còn vướng. Nếu không còn ai phải trả, hoàn tất ở bước đọc. Nếu người dùng nói “khoan gửi, cho mình xem QR của Kiệt”, giữ lời nhắc ở trạng thái chưa gửi và mở QR.
- **Giữ giới hạn cho vòng tool.** Nếu cùng một truy vấn trả cùng blocker, đổi sang câu hỏi hoặc picker. Khi lỗi mạng, giữ bằng chứng đã đọc, draft và trạng thái ghi. Khi hết ngân sách thời gian của lượt, cho biết bước đã hoàn thành và bước còn lại. Voice và text cập nhật cùng transcript, bản duyệt và task đang mở.

## 4. Phạm vi “toàn bộ app” và cách kiểm chứng

Mỗi thao tác người dùng nhìn thấy cần một dòng đối chiếu **điểm vào UI → kết quả nghiệp vụ → tool → quyền → bằng chứng hoàn thành**. Bảng dưới gom các miền để chia đợt triển khai. Tên tool là đề xuất. Chỉ đưa một khả năng vào danh sách Agent công bố sau khi chạy được qua điểm vào thật với đúng vai trò.

| Miền | Người dùng có thể giao gì | Điểm nối và bằng chứng hoàn thành |
|---|---|---|
| Tổng quan và lịch sử | Tìm chuyến cũ theo tên, người hoặc thời gian. Lọc chuyến dang dở, mở đúng hoạt động hoặc hóa đơn. | Dùng truy vấn có actor và route điều hướng. Bao gồm hoạt động đã hoàn tất khi hỏi lịch sử. Tên trùng trả các ứng viên kèm ngày. [Tổng quan](apps/web/app/paymates-ui/screens/OverviewScreen.tsx) |
| Hoạt động và thành viên | Tạo hoạt động, đổi tên, thêm người, xem thành viên hoặc chi tiết. | Gọi API hoạt động và dùng ID trả về cho lượt tiếp. Hai đường UI/Agent phải tạo cùng danh sách và cùng vai trò organizer. [Activities](apps/api/src/routes/activities.ts) |
| Hóa đơn và chia tiền | Nói hoặc đưa ảnh để ghi hóa đơn, chỉnh người trả, chia đều hoặc theo món, làm rõ khoản treo. | Mở picker khi cần ảnh. OCR trả draft, validator đối chiếu tiền và người. Sau duyệt, thẻ dẫn đến đúng hóa đơn và tổng phân bổ khớp từng đồng. [AI/OCR](apps/api/src/routes/ai.ts) · [Receipts](apps/api/src/routes/receipts.ts) |
| Quyết toán | Hỏi mình phải trả bao nhiêu, ai còn phải trả trong chuyến, đã thu của ai, đánh dấu đã thu. | Dùng lại phép tính summary phía server. Phân biệt số đã chốt và tạm tính, số người duy nhất và số khoản. Câu “ai nợ tôi” còn cần xác lập đúng chủ nợ. Đọc lại sau ghi để câu tiếp theo phản ánh số mới. [Settlements](apps/api/src/routes/settlements.ts) |
| VietQR, tài khoản nhận và chia sẻ | Hiện QR của đúng người/khoản, cấu hình tài khoản nhận, mở hoặc sao chép link đối soát. | Tái dùng modal/route theo ID và quyền của UI. Hiện QR là kết quả của yêu cầu xem QR. Đánh dấu đã trả là một nghiệp vụ riêng. Với clipboard bị trình duyệt chặn, hiện link để người dùng sao chép. [Chi tiết hoạt động](apps/web/app/paymates-ui/screens/ActivityDetailScreen.tsx) |
| Zalo | Chuẩn bị lời nhắc cá nhân/nhóm, liên kết hoặc gỡ liên kết nhóm và theo dõi kết quả gửi. | Tái dùng trạng thái liên kết và API từng kênh. Nếu cần dán mã vào Zalo, đưa mã đúng chỗ, giữ task đến khi backend có trạng thái liên kết. Chỉ báo gửi thành công sau ACK phù hợp với kênh. [Zalo](apps/api/src/routes/zalo.ts) · [Zalo nhóm](apps/api/src/routes/zalo-groups.ts) |
| Nhóm và danh bạ | Tìm, tạo, sửa danh tính hoặc tái sử dụng nhóm khi sản phẩm có cung cấp tính năng đó cho người dùng. | Branch còn component và API này, nhưng header hiện tại không có mục điều hướng nhóm. Chốt khả năng nào thuộc sản phẩm đang phát hành trước khi expose. Gỡ ràng buộc prompt “manual only” trên từng khả năng đã bật. [Shell](apps/web/app/paymates-ui/components/ShellLayout.tsx) · [Groups](apps/api/src/routes/groups.ts) · [People](apps/api/src/routes/people.ts) |
| Truy cập công khai và tài khoản | Mở trang đối soát công khai, xem phần được chia sẻ, chuyển sang đăng nhập khi muốn vào workspace, đăng xuất khi yêu cầu. | Phạm vi của khách chỉ gồm dữ liệu public được hiển thị. Đăng nhập/đăng ký qua UI xác thực, sau đó tiếp tục đúng đích. Đăng xuất kết thúc phiên Agent. [Public view](apps/web/app/paymates-ui/screens/PublicViewScreen.tsx) · [Auth](apps/web/app/paymates-ui/screens/AuthScreen.tsx) |

Truy vấn workspace luôn xác thực actor và lọc quyền trước tìm kiếm, tính tổng hoặc phân trang. Route summary hiện có fallback phục vụ trang công khai. Tách hàm tính số dư để tái sử dụng trên hai phạm vi đọc. Với câu hỏi xuyên chuyến, gom theo person ID sau khi tính từng khoản và đếm toàn tập trước khi giới hạn số dòng chi tiết. [Kiểm tra quyền](apps/api/src/routes/shared.ts) · [Summary](apps/api/src/routes/settlements.ts)

## 5. Lời chào mở ra một việc hữu ích

Khi mở Agent, gửi một gói ngữ cảnh nhỏ gồm mục đích mở, tên đối tượng thực sự đang xem và tối đa một việc liên quan có dữ kiện mới. Model chọn có nên nhắc việc ấy và diễn đạt theo tình huống. Ví dụ ở màn chi tiết, có thể chào “Chuyến Đà Lạt của bạn thế nào rồi?”. Nếu người dùng đã bắt đầu nói hoặc gõ lệnh, ưu tiên ngay lượt của họ. Nếu truy vấn chậm, cho phép mở hội thoại với ngữ cảnh sẵn có. Không chặn mic để chờ thống kê.

| Tình huống | Trải nghiệm tiếp theo mà Agent có thể cung cấp |
|---|---|
| Đang xem chuyến có một hóa đơn chưa chia xong | “Bữa tối hôm qua còn một món chưa chia. Mình giúp bạn chia tiếp nhé?” Khi người dùng đáp “món đó của Lâm”, cập nhật đúng dòng và hiện bản chia mới. |
| Mở tổng quan khi hai chuyến có khoản phải thu đã chốt | Có thể tóm tắt số chuyến. “Ai vậy?” trả tên và khoản theo phạm vi vừa nhắc. “Mở chuyến cũ hơn” điều hướng được ngay. |
| Vừa bị ngắt giữa lúc đọc hai ảnh hóa đơn | “Mình đã đọc ảnh đầu. Bạn muốn tiếp tục với ảnh thứ hai không?” Chỉ đưa gợi ý khi phiên có bản nháp và trạng thái ảnh còn dùng được. |
| Vừa tạo hoạt động, người dùng hỏi “giờ tôi làm được gì?” | Dựa vào hoạt động còn trống và quyền hiện tại để gợi ý thêm hóa đơn bằng ảnh hoặc lời nói. Người dùng nói “để sau” thì kết thúc gợi ý. |

Đây là những lời mời có thể bỏ qua. Việc mở mic hay nhận một gợi ý không tự kích hoạt gửi tin, sửa sổ hoặc mở một màn hình khác. Chỉ lưu sự kiện và dữ kiện tối thiểu đủ để nối việc dở. Mỗi gợi ý cần một đối tượng, một lý do còn hiệu lực và một hành động mà phiên hiện tại thực hiện được.

## 6. Lộ trình và tiêu chí phát hành

| Mốc | Lát cắt có thể dùng thật | Cách nghiệm thu |
|---|---|---|
| 1. Hành vi và phiên chung | Thay prompt theo mục tiêu, tách dữ kiện tool khỏi câu nói, dùng cùng trạng thái cho text/voice. Hoàn thiện tạo hoạt động và tra cứu một chuyến. | Replay cùng audio Piper của Phúc trong các ngữ cảnh ở mục 1. Chấm intent, đối tượng, kết quả DB, câu hỏi thừa và câu hỏi cần thiết bị bỏ sót. Chấp nhận nhiều câu trả lời tự nhiên cho cùng hành vi đúng. |
| 2. Tra cứu và nối việc | Thêm truy vấn số dư có quyền, lịch sử, câu hỏi nối tiếp, lời chào có căn cứ và ngắt lời. | So câu trả lời với summary cho chuyến đã đóng, trả một phần, hai người trùng tên, một người ở hai chuyến và dữ liệu vừa đổi. Đo thời gian đến khi người dùng nghe hoặc thấy câu trả lời hữu ích đầu tiên. |
| 3. Các thao tác nghiệp vụ | Hoàn thiện hóa đơn/OCR, chia theo món, thu tiền, VietQR, chia sẻ và Zalo qua các handler dùng chung. | Chạy cùng fixture qua UI và Agent. So tài nguyên, số tiền và trạng thái giao nhận. Replay sửa giữa lượt duyệt, mất ACK và gửi một phần. Một câu hỏi đọc tạo 0 mutation. |
| 4. Phủ toàn bộ tính năng phát hành | Hoàn tất các hàng còn lại của danh mục theo vai trò và bề mặt công khai. Mỗi tính năng mới đi kèm tool hoặc bước tương tác cần thiết trong cùng thay đổi. | Báo độ phủ bằng số thao tác đạt cùng kết quả qua Agent/UI trên tổng thao tác khả dụng theo vai trò. Ghi rõ từng thao tác còn thiếu và lý do. |

**Thí nghiệm đầu tiên.** Với cùng thông tin về bữa ăn và ba người, Agent có biết lúc nào Phúc đang giao việc, lúc nào Phúc đang trả lời một câu hỏi, và lúc nào cần phân giải một người tên Kiệt? So baseline hiện tại với prompt mới trên cùng model, audio và trạng thái app. Tách lỗi nghe tên khỏi lỗi hiểu ý và lỗi gọi tool. Ghi số lần người dùng phải sửa, tỉ lệ hoàn thành đúng, ghi sai/trùng, thời gian đến kết quả có thể dùng và số lượt model trên tác vụ thành công. Kết quả nghiệp vụ và độ phù hợp của lời đáp quyết định phát hành. Thời gian phát âm câu đầu chỉ là một chỉ số chẩn đoán.
