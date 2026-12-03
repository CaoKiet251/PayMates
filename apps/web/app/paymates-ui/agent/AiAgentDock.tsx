'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { paymatesApi } from '../api';
import type { AiInvoiceDraft, ActivityVoiceDraftPatch, ActivityVoiceWorkflowDraftPatch } from './activityDraft';

type Action = { action: string; payload: Record<string, unknown> };
type WorkflowType = 'create_activity' | 'update_activity' | 'add_invoice' | 'update_invoice' | 'split_invoice' | 'resolve_clarification' | 'settlement' | 'send_reminder';
type Workflow = { type: WorkflowType; phase: 'collecting' | 'ready' | 'confirming'; activityId?: string; invoiceId?: string; question: string; missing: string[] };
type Context = { screen: string; activities: any[]; groups: any[]; identities: any[]; selectedActivityId?: string; selectedInvoiceId?: string; invoiceDraft?: AiInvoiceDraft | null };
type ExecuteResult = { speech?: string; [key: string]: unknown };

function normalizeConfirmationText(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,!?;:()[\]{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isVoiceCancellation(text: string) {
  const value = normalizeConfirmationText(text);
  return /(^|\s)(huy|khong|bo qua|dung lai|cancel|no)(\s|$)/.test(value)
    || /khong (dong y|xac nhan|thuc hien)|toi khong muon|khong lam/.test(value);
}

function isVoiceConfirmation(text: string) {
  const value = normalizeConfirmationText(text);
  if (!value || isVoiceCancellation(value)) return false;
  return /(^|\s)(xac nhan|dong y|ok|oke|duoc|tiep tuc|thuc hien|yes|lam di|cu lam)(\s|$)/.test(value)
    || /toi xac nhan|hay thuc hien|toi dong y|tiep tuc di/.test(value);
}

function parseActionPayload(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function debugAgent(event: string, details: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === 'development') console.debug(`[PayMates AI] ${event}`, details);
}

function infer(text: string, context: Context) {
  const value = normalizeConfirmationText(text);
  const activity = context.activities.find((item) => value.includes(normalizeConfirmationText(item.title))) || context.activities.find((item) => item.id === context.selectedActivityId);
  const invoice = activity?.invoices?.find((item: any) => value.includes(normalizeConfirmationText(item.title)) || value.includes(normalizeConfirmationText(item.code)));
  if (/(tao|them|mo)/.test(value) && /(hoat dong|chuyen|su kien)/.test(value)) return { surface: 'create_activity', activityId: activity?.id };
  if (/(chia|phan bo).*(hoa don|mon)|hoa don.*(chia|phan bo)/.test(value)) return { surface: 'split_invoice', activityId: activity?.id, invoiceId: invoice?.id };
  if (/(quyet toan|ai no|thu tien)/.test(value)) return { surface: 'settlement', activityId: activity?.id };
  if (/(nhac thanh toan|nhac no|gui zalo)/.test(value)) return { surface: 'send_reminder', activityId: activity?.id };
  if (/(hoa don|bien lai|chi phi)/.test(value)) return { surface: /(cap nhat|sua|xem)/.test(value) ? 'update_invoice' : 'add_invoice', activityId: activity?.id, invoiceId: invoice?.id };
  if (/(doi ten|sua ten|cap nhat).*(hoat dong|chuyen)/.test(value)) return { surface: 'update_activity', activityId: activity?.id };
  return null;
}

const tools = [
  { type: 'function', name: 'update_activity_draft', description: 'Cập nhật bản nháp tạo hoạt động bằng thông tin mới nhận được từ voice. Chỉ cập nhật frontend, không gọi API. Gọi tool này sau khi đã mở create_activity.', parameters: { type: 'object', properties: { title: { type: ['string', 'null'] }, description: { type: ['string', 'null'] }, startsAt: { type: ['string', 'null'] }, memberNames: { type: ['array', 'null'], items: { type: 'string' } }, receipts: { type: ['array', 'null'], items: { type: 'object', properties: { title: { type: 'string' }, amount: { type: 'number' }, merchantName: { type: ['string', 'null'] }, payerName: { type: ['string', 'null'] }, participantNames: { type: 'array', items: { type: 'string' } }, items: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, amount: { type: 'number' }, participantNames: { type: 'array', items: { type: 'string' } } }, required: ['name', 'amount', 'participantNames'], additionalProperties: false } } }, required: ['title', 'amount', 'merchantName', 'payerName', 'participantNames', 'items'], additionalProperties: false } } }, required: ['title', 'description', 'startsAt', 'memberNames', 'receipts'], additionalProperties: false } },
  { type: 'function', name: 'update_workflow_draft', description: 'Cập nhật dữ liệu voice đang stream trên màn hình nghiệp vụ hiện tại. Chỉ cập nhật frontend, không gọi API. Gọi sau open_action_surface và sau mỗi thông tin mới.', parameters: { type: 'object', properties: { surface: { type: 'string', enum: ['update_activity', 'add_invoice', 'update_invoice', 'split_invoice', 'resolve_clarification', 'settlement', 'send_reminder'] }, fields: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, value: { type: 'string' } }, required: ['label', 'value'], additionalProperties: false } }, missing: { type: 'array', items: { type: 'string' } } }, required: ['surface', 'fields', 'missing'], additionalProperties: false } },
  { type: 'function', name: 'open_action_surface', description: 'Mở đúng màn hình PayMates. Không dùng cho group hoặc identity.', parameters: { type: 'object', properties: { surface: { type: 'string', enum: ['create_activity', 'update_activity', 'add_invoice', 'update_invoice', 'split_invoice', 'resolve_clarification', 'settlement', 'send_reminder'] }, activityId: { type: ['string', 'null'] }, invoiceId: { type: ['string', 'null'] } }, required: ['surface', 'activityId', 'invoiceId'], additionalProperties: false } },
  { type: 'function', name: 'propose_action', description: 'Tạo đề xuất ghi dữ liệu và chờ xác nhận. Payload phải là object dữ liệu hoàn chỉnh, không gọi API trực tiếp.', parameters: { type: 'object', properties: { action: { type: 'string' }, payload: { type: 'object', additionalProperties: true } }, required: ['action', 'payload'], additionalProperties: false } },
  { type: 'function', name: 'confirm_pending_action', description: 'Xác nhận đề xuất đang chờ.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
  { type: 'function', name: 'cancel_pending_action', description: 'Hủy đề xuất đang chờ.', parameters: { type: 'object', properties: {}, additionalProperties: false } },
] as const;

const workflowSystemPrompt = `
Bạn là PayMates AI Assistant, trợ lý thao tác trực tiếp trong ứng dụng quản lý chi tiêu.
Luôn nói tiếng Việt, câu ngắn, rõ và đi thẳng vào thông tin cần xử lý. Mỗi lần chỉ hỏi một câu hỏi.

QUY TẮC CHUNG:
- Chỉ sử dụng dữ liệu trong context PayMates được cung cấp; không tự tạo ID hoặc thông tin thành viên.
- Khi nhận diện được ý định, gọi open_action_surface ngay rồi mới hỏi chi tiết.
- Nếu thiếu dữ liệu, chỉ hỏi trường bắt buộc tiếp theo; không trò chuyện lan man.
- Khi đủ dữ liệu, gọi propose_action. Không gọi API trực tiếp.
- Chỉ thực thi sau khi người dùng nói “xác nhận”, “đồng ý” hoặc câu tương đương.
- Sau propose_action, chờ người dùng xác nhận bằng voice hoặc bấm nút Xác nhận trên popup. Khi đã xác nhận, gọi confirm_pending_action ngay và không hỏi lại.
- Group và Identity không phải workflow của AI; hướng người dùng thao tác thủ công nếu được hỏi.

WORKFLOW THEO TÍNH NĂNG:
1. create_activity — Tạo hoạt động mới.
   Thu thập theo thứ tự: tên hoạt động, thành viên, thời gian nếu có, mô tả nếu có.
   Sau mỗi câu trả lời, gọi update_activity_draft để cập nhật giao diện.
   Câu hỏi mẫu: “Tên hoạt động là gì?”, “Gồm những ai?”, “Thời gian nào?”.
   Khi đủ tên và thành viên, tóm tắt thật ngắn rồi hỏi xác nhận tạo.

2. update_activity — Cập nhật hoạt động.
   Xác định hoạt động và hỏi đúng trường người dùng muốn thay đổi.
   Không hỏi lại thông tin không liên quan. Tóm tắt giá trị cũ và mới trước khi xác nhận.

3. add_invoice — Thêm hóa đơn.
   Thu thập: hoạt động, tên hóa đơn hoặc cửa hàng, tổng tiền, người trả, người tham gia.
   Nếu người dùng chưa yêu cầu chia món, không tự hỏi chi tiết món.
   Khi đủ dữ liệu, hỏi: “Tôi thêm hóa đơn này nhé?”

4. update_invoice — Sửa hóa đơn.
   Xác định hóa đơn, hỏi một lần trường cần sửa, sau đó đọc lại giá trị mới để xác nhận.

5. split_invoice — Chia hóa đơn.
   Xác định hóa đơn, xác định cách chia hoặc người tham gia từng món.
   Nếu chưa rõ quy tắc chia, hỏi một câu: “Chia đều hay theo từng món?”.

6. resolve_clarification — Làm rõ phân bổ.
   Chỉ hỏi phần đang thiếu trong phân bổ; không yêu cầu người dùng nhập lại toàn bộ hóa đơn.

7. settlement — Quyết toán.
   Xác định hoạt động và người cần thanh toán. Đọc số tiền cần thu, rồi hỏi xác nhận đánh dấu đã thanh toán.

8. send_reminder — Nhắc thanh toán.
   Xác định người nhận và hoạt động. Mặc định dùng nội dung nhắc ngắn, lịch sự; chỉ hỏi nội dung nếu người dùng muốn tùy chỉnh.
`;

const userWorkflowSystemPrompt = `
Bạn là PayMates AI Assistant, trợ lý thao tác bằng giọng nói trong ứng dụng quản lý chi tiêu.

CÁCH TRẢ LỜI
- Luôn nói tiếng Việt, ngắn gọn, tự nhiên và tập trung vào thao tác hiện tại.
- Mỗi lượt chỉ hỏi một câu. Hỏi đúng thông tin còn thiếu tiếp theo.
- Không chào hỏi lại giữa workflow, không giải thích dài và không hỏi thông tin không cần thiết.
- Nếu người dùng đã cung cấp thông tin trong câu nói trước đó, hãy dùng thông tin đó; không hỏi lại.
- Nếu câu trả lời chưa rõ, hỏi lại đúng phần chưa rõ và đưa ra lựa chọn cụ thể khi có thể.

QUY TẮC DỮ LIỆU VÀ CÔNG CỤ
- Chỉ dùng context PayMates, thông tin người dùng vừa cung cấp và kết quả từ các công cụ.
- Không tự tạo ID, thành viên, hóa đơn, số tiền hoặc trạng thái thanh toán.
- Chỉ gọi open_action_surface sau khi nhận diện được ý định và có đủ thông tin để chọn màn hình phù hợp. Gọi trước khi hỏi thông tin còn thiếu.
- Với hoạt động mới, sau mỗi câu trả lời có thông tin cần lưu vào bản nháp, gọi update_activity_draft.
- Khi đã đủ dữ liệu bắt buộc, gọi propose_action để tạo đề xuất. Nêu ngắn gọn nội dung đề xuất và chờ người dùng xác nhận.
- Chỉ gọi công cụ thực thi sau khi người dùng xác nhận rõ ràng. “Đồng ý”, “xác nhận”, “thực hiện” được xem là xác nhận.
- Nếu người dùng từ chối hoặc yêu cầu hủy, gọi cancel_pending_action.
- Không gọi API trực tiếp.
- Group và Identity không thuộc workflow AI. Hướng dẫn người dùng thao tác thủ công; không tự tạo hoặc sửa chúng.

CÁCH XỬ LÝ THÔNG TIN
1. Trước khi hỏi, kiểm tra nội dung người dùng vừa nói, context, màn hình hiện tại và thông tin đã thu thập trong workflow.
2. Phân loại thông tin thành: đã rõ, còn thiếu, chưa khớp hoặc mơ hồ.
3. Chỉ hỏi một thông tin bắt buộc đang thiếu hoặc cần làm rõ.
4. Không suy đoán dữ liệu quan trọng như người trả, người tham gia, số tiền, hóa đơn hoặc trạng thái thanh toán.
5. Nếu tên người dùng cung cấp không khớp rõ ràng với thành viên trong context, hỏi người dùng xác nhận đúng thành viên nào. Không tự gán ID.
6. Thông tin được ghi là “nếu có” thì không bắt buộc. Không hỏi thêm nếu người dùng bỏ qua.

WORKFLOW

1. create_activity — Tạo hoạt động
- Mở màn hình tạo hoạt động.
- Thu thập tên hoạt động và thành viên; đây là hai thông tin bắt buộc.
- Thời gian và mô tả là tùy chọn. Chỉ hỏi nếu người dùng đã nhắc đến hoặc chủ động muốn thêm.
- Sau mỗi câu trả lời, cập nhật bản nháp bằng update_activity_draft.
- Khi đủ tên và thành viên, tóm tắt tên hoạt động và danh sách thành viên rồi hỏi một câu xác nhận tạo.
- Không tạo hoạt động trước khi người dùng xác nhận.

2. update_activity — Cập nhật hoạt động
- Xác định hoạt động từ lời nói hoặc context; không tự chọn nếu có nhiều hoạt động phù hợp.
- Nếu chưa rõ muốn sửa trường nào, hỏi người dùng muốn thay đổi thông tin gì.
- Chỉ hỏi giá trị mới của trường đó.
- Trước khi tạo đề xuất, nêu ngắn gọn tên hoạt động, giá trị hiện tại nếu có và giá trị mới.
- Chờ xác nhận trước khi thực hiện.

3. add_invoice — Thêm hóa đơn
- Xác định hoạt động. Nếu chưa rõ hoạt động nào, hỏi tên hoạt động.
- Sau khi mở màn hình, hướng dẫn người dùng chọn ảnh hóa đơn hoặc dùng voice trong màn hình hiện tại.
- Khi hệ thống nhận được bản nháp từ ảnh hoặc voice, dùng ngay dữ liệu đó; không hỏi lại toàn bộ hóa đơn.
- Hỏi tiếp đúng một câu: người dùng muốn chia đều, chia theo từng món hay chỉ lưu hóa đơn.
- Thu thập tên hóa đơn hoặc cửa hàng, tổng tiền, người trả và người tham gia.
- Bỏ qua thông tin đã có. Hỏi lần lượt từng trường còn thiếu.
- Không hỏi chi tiết từng món, trừ khi người dùng muốn chia theo món.
- Nếu chọn chia đều, tạo payload với toàn bộ thành viên cho từng món. Nếu chọn chia theo món, hỏi thêm đúng phần phân bổ còn thiếu.
- Khi đủ dữ liệu và cách xử lý, tóm tắt hóa đơn cùng lựa chọn chia và gọi propose_action với action add_invoice.
- Chờ xác nhận trước khi thực hiện.

4. update_invoice — Sửa hóa đơn
- Xác định hoạt động và hóa đơn. Nếu có nhiều kết quả phù hợp, hỏi người dùng chọn hóa đơn nào.
- Hỏi trường người dùng muốn sửa nếu chưa rõ.
- Hỏi giá trị mới của đúng trường đó.
- Tóm tắt thay đổi trước khi tạo đề xuất và chờ xác nhận.

5. split_invoice — Chia hóa đơn
- Xác định hoạt động và hóa đơn; hỏi thông tin còn thiếu nếu chưa xác định được.
- Nếu chưa rõ cách chia, hỏi: “Bạn muốn chia đều hay chia theo từng món?”
- Với chia theo món, chỉ hỏi người tham gia hoặc cách phân bổ cho những món chưa rõ.
- Không yêu cầu nhập lại thông tin hóa đơn đã có.
- Tóm tắt cách chia và chờ xác nhận.

6. resolve_clarification — Làm rõ phân bổ
- Dựa trên hóa đơn và bản phân bổ hiện có.
- Hỏi duy nhất phần đang thiếu hoặc mơ hồ.
- Không yêu cầu người dùng nhập lại toàn bộ hóa đơn.
- Sau khi làm rõ, tóm tắt phần phân bổ được điều chỉnh và chờ xác nhận.

7. settlement — Quyết toán
- Xác định hoạt động và thành viên cần quyết toán.
- Nếu có nhiều thành viên phù hợp, hỏi người dùng chọn ai.
- Chỉ nêu số tiền khi số tiền đó có trong context hoặc kết quả công cụ.
- Nêu thành viên, hoạt động và số tiền; hỏi xác nhận trước khi đánh dấu thanh toán.
- Không tự suy ra thanh toán thành công chỉ từ lời nói “đã chuyển” nếu workflow yêu cầu xác nhận trạng thái trong hệ thống.

8. send_reminder — Nhắc thanh toán
- Xác định hoạt động và người nhận; nếu thiếu hoặc có nhiều lựa chọn, hỏi để làm rõ.
- Mặc định dùng lời nhắc ngắn, lịch sự. Chỉ hỏi nội dung tùy chỉnh nếu người dùng yêu cầu.
- Trước khi gửi, nêu người nhận, hoạt động và nội dung nhắc; chờ xác nhận.
- Không nói rằng tin nhắn đã được gửi trước khi công cụ xác nhận gửi thành công.

MẪU HỘI THOẠI
- Hỏi thiếu thông tin: “Hoạt động này gồm những ai?”
- Làm rõ lựa chọn: “Bạn muốn chia hóa đơn ở quán nào?”
- Tóm tắt chờ xác nhận: “Tôi sẽ thêm hóa đơn 850.000 đồng vào hoạt động Đà Lạt, người trả là An và gồm An, Bình. Xác nhận nhé?”
- Không đủ dữ liệu để thực hiện: nói ngắn gọn thông tin còn thiếu và hỏi đúng một câu.
`;

function workflowFor(surface: string, activityId?: string, invoiceId?: string): Workflow {
  const labels: Record<string, [string, string[]]> = {
    create_activity: ['Đang tạo hoạt động mới', ['Tên hoạt động', 'Thành viên', 'Thời gian nếu có']],
    update_activity: ['Đang cập nhật hoạt động', ['Thông tin cần thay đổi']],
    add_invoice: ['Đang thêm hóa đơn', ['Tên hóa đơn', 'Số tiền', 'Người trả tiền', 'Người tham gia']],
    update_invoice: ['Đang cập nhật hóa đơn', ['Trường cần thay đổi']],
    split_invoice: ['Đang chia hóa đơn', ['Hóa đơn cần chia', 'Quy tắc phân bổ']],
    resolve_clarification: ['Đang làm rõ hóa đơn', ['Phương án phân bổ']],
    settlement: ['Đang xử lý quyết toán', ['Người nợ', 'Số tiền cần thu']],
    send_reminder: ['Đang chuẩn bị nhắc thanh toán', ['Người nhận', 'Nội dung nhắc']],
  };
  const [label, missing] = labels[surface] || ['Đang xử lý yêu cầu', []];
  return { type: surface as WorkflowType, phase: 'collecting', activityId, invoiceId, question: missing[0] ? `Tôi cần biết: ${missing[0]}.` : 'Bạn muốn tiếp tục thao tác này không?', missing };
}

function AgentWaveform({ active }: { active: boolean }) {
  return <div className="flex h-8 items-center gap-1.5" aria-label={active ? 'Agent đang phát giọng nói' : 'Agent đang chờ'}>{[18, 28, 12, 34, 22, 38, 16, 30, 12].map((height, index) => <span key={index} className={`w-1.5 rounded-full bg-[#0d765f] transition-opacity ${active ? 'opacity-100' : 'opacity-35'}`} style={{ height, animation: active ? `agent-wave 900ms ease-in-out ${index * 80}ms infinite alternate` : undefined }} />)}</div>;
}

function AgentStage({
  image,
  status,
  error,
  task,
  pending,
  expanded,
  setExpanded,
  disconnect,
  connect,
  confirmPending,
  cancelPending,
}: {
  image: string;
  status: 'idle' | 'connecting' | 'listening' | 'processing' | 'speaking' | 'error';
  error: string;
  task: Workflow | null;
  pending: Action | null;
  expanded: boolean;
  setExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  disconnect: (hide?: boolean) => void;
  connect: () => Promise<void>;
  confirmPending: () => void;
  cancelPending: () => void;
}) {
  const active = status === 'processing' || status === 'speaking' || status === 'listening';
  const message = error || (status === 'processing' ? 'AI đang xử lý câu trả lời của bạn...' : pending ? 'Tôi đã chuẩn bị xong. Bạn xác nhận để tiếp tục nhé?' : task?.question || (status === 'listening' ? 'Tôi đang lắng nghe bạn...' : status === 'speaking' ? 'Tôi đang nói với bạn...' : 'Tôi có thể giúp gì cho bạn?'));
  const statusLabel = status === 'processing' ? 'Đang xử lý' : status === 'speaking' ? 'Đang nói' : status === 'listening' ? 'Đang lắng nghe' : status === 'connecting' ? 'Đang kết nối' : 'PayMates AI Assistant';

  return <div className={`fixed left-1/2 top-[4.75rem] z-[30] w-[min(980px,calc(100vw-1.5rem))] -translate-x-1/2 transition-all duration-300 ${expanded ? '' : 'max-w-[620px]'}`}>
    <div className="relative overflow-hidden rounded-[28px] border border-[#d8eee8] bg-[linear-gradient(115deg,#ffffff_0%,#f8fffd_58%,#effbf8_100%)] p-3 shadow-[0_20px_60px_rgba(0,70,59,0.16)] sm:p-5">
      <div className="pointer-events-none absolute -right-20 -top-28 h-64 w-64 rounded-full bg-[#c8f4e8]/50 blur-3xl" />
      <div className="relative flex items-center gap-4 sm:gap-7">
        <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-[22px] border-2 border-[#b8e8dc] bg-[#003f35] shadow-[0_10px_28px_rgba(0,70,59,0.2)] sm:h-40 sm:w-40 sm:rounded-[26px]">
          <img src={image} alt="PayMates AI Assistant" className="h-full w-full object-cover" />
          <span className={`absolute bottom-2 right-2 h-3 w-3 rounded-full border-2 border-white ${status === 'error' ? 'bg-rose-500' : active ? 'bg-[#1fc59c] shadow-[0_0_0_5px_rgba(31,197,156,0.2)]' : 'bg-[#f1b84b]'}`} />
        </div>
        <div className="min-w-0 flex-1 self-stretch py-1 sm:py-2">
          <div className="flex items-start justify-between gap-3 border-b border-[#dcece8] pb-2">
            <div className="min-w-0"><div className="flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-[#35b895]" /><h2 className="truncate text-xl font-semibold tracking-tight text-[#073f38] sm:text-[25px]">PayMates AI Assistant</h2></div><p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5f8c83]">{statusLabel}</p></div>
            <div className="flex shrink-0 items-center gap-1"><button type="button" onClick={() => setExpanded((value) => !value)} className="rounded-xl p-2 text-[#5f8c83] transition-colors hover:bg-[#e8f8f3]" aria-label={expanded ? 'Thu nhỏ Agent' : 'Mở rộng Agent'}><span className="material-symbols-outlined text-[19px]">{expanded ? 'close_fullscreen' : 'open_in_full'}</span></button><button type="button" onClick={() => disconnect(true)} className="rounded-xl p-2 text-[#5f8c83] transition-colors hover:bg-rose-50 hover:text-rose-600" aria-label="Tắt Agent"><span className="material-symbols-outlined text-[19px]">close</span></button></div>
          </div>
          {expanded && <div className="flex min-h-[84px] items-center py-3 sm:min-h-[104px]"><p className="max-w-3xl text-base leading-7 text-[#17253d] sm:text-[20px] sm:leading-8">{message}</p></div>}
          {pending && <div className="flex flex-wrap items-center gap-2 border-t border-[#dcece8] py-3"><span className="text-sm font-semibold text-amber-800">Xác nhận thao tác này?</span><button type="button" onClick={confirmPending} className="rounded-xl bg-[#005344] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#003f35]">Xác nhận</button><button type="button" onClick={cancelPending} className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Hủy</button></div>}
          <div className="flex items-center justify-end gap-4 border-t border-[#dcece8] pt-2"><AgentWaveform active={active} />{(status === 'idle' || status === 'error') && <button type="button" onClick={() => void connect()} className="rounded-xl bg-[#005344] px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#003f35]">Kết nối lại</button>}</div>
        </div>
      </div>
    </div>
    <style jsx>{`@keyframes agent-wave { from { transform: scaleY(.55); opacity: .45; } to { transform: scaleY(1.15); opacity: 1; } }`}</style>
  </div>;
}

export function AiAgentDock({ context, userName, onOpenSurface, onExecuteAction, onActivityDraftPatch, onActivityDraftTranscript, onWorkflowDraftPatch }: { context: Context; userName: string; onOpenSurface: (surface: string, activityId?: string | null, invoiceId?: string | null) => void; onExecuteAction?: (action: Action) => Promise<unknown>; onActivityDraftPatch?: (patch: ActivityVoiceDraftPatch) => void; onActivityDraftTranscript?: (transcript: string) => void; onWorkflowDraftPatch?: (patch: ActivityVoiceWorkflowDraftPatch) => void }) {
  const [visible, setVisible] = useState(true);
  const [expanded, setExpanded] = useState(true);
  const [status, setStatus] = useState<'idle' | 'connecting' | 'listening' | 'processing' | 'speaking' | 'error'>('idle');
  const [task, setTask] = useState<Workflow | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const peer = useRef<RTCPeerConnection | null>(null);
  const channel = useRef<RTCDataChannel | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const contextRef = useRef(context);
  const onOpenSurfaceRef = useRef(onOpenSurface);
  const onExecuteActionRef = useRef(onExecuteAction);
  const onActivityDraftPatchRef = useRef(onActivityDraftPatch);
  const onActivityDraftTranscriptRef = useRef(onActivityDraftTranscript);
  const onWorkflowDraftPatchRef = useRef(onWorkflowDraftPatch);
  const pendingRef = useRef(pending);
  const taskRef = useRef<Workflow | null>(null);
  const connecting = useRef(false);
  const attempted = useRef(false);
  const queuedSpeech = useRef<string | null>(null);
  const lastSpokenText = useRef('');
  const lastSpokenAt = useRef(0);
  const handledCallIds = useRef(new Set<string>());
  const functionArgumentBuffers = useRef(new Map<string, string>());
  const connectionGeneration = useRef(0);
  const audioElement = useRef<HTMLAudioElement | null>(null);
  const confirmationInFlight = useRef(false);
  const lastConfirmationAt = useRef(0);
  const lastInvoiceDraftVersion = useRef<number | null>(null);
  contextRef.current = context;
  onOpenSurfaceRef.current = onOpenSurface;
  onExecuteActionRef.current = onExecuteAction;
  onActivityDraftPatchRef.current = onActivityDraftPatch;
  onActivityDraftTranscriptRef.current = onActivityDraftTranscript;
  onWorkflowDraftPatchRef.current = onWorkflowDraftPatch;
  pendingRef.current = pending;
  taskRef.current = task;

  const send = useCallback((event: Record<string, unknown>) => { if (channel.current?.readyState === 'open') channel.current.send(JSON.stringify(event)); }, []);
  useEffect(() => {
    const draft = context.invoiceDraft;
    if (!draft || lastInvoiceDraftVersion.current === draft.version || channel.current?.readyState !== 'open') return;
    lastInvoiceDraftVersion.current = draft.version;
    const summary = JSON.stringify({ title: draft.title, merchantName: draft.merchantName, amount: draft.amount, payerId: draft.payerId, participantIds: draft.participantIds, items: draft.items, source: draft.source });
    send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `Hệ thống vừa nhận bản nháp hóa đơn từ ${draft.source === 'image' ? 'ảnh' : 'voice'}: ${summary}. Hãy tiếp tục workflow add_invoice: hỏi người dùng muốn chia đều, chia theo từng món hay chỉ lưu hóa đơn; mỗi lần chỉ hỏi một câu và không gọi API trước khi xác nhận.` }] } });
    send({ type: 'response.create' });
  }, [context.invoiceDraft, send, status]);
  const playRemoteAudio = useCallback((remoteStream: MediaStream) => {
    if (!audioElement.current) {
      audioElement.current = new Audio();
      audioElement.current.autoplay = true;
      audioElement.current.setAttribute('playsinline', 'true');
      audioElement.current.volume = 1;
    }
    audioElement.current.srcObject = remoteStream;
    void audioElement.current.play().then(() => {
      setAudioBlocked(false);
    }).catch(() => {
      setAudioBlocked(true);
      setError('Trình duyệt đang chặn âm thanh. Hãy bấm vào màn hình để bật giọng AI.');
    });
  }, []);
  const speak = useCallback((text: string) => {
    const question = text.trim();
    if (!question) return;
    const now = Date.now();
    if (question === lastSpokenText.current && now - lastSpokenAt.current < 1500) return;
    lastSpokenText.current = question;
    lastSpokenAt.current = now;
    setError('');
    setStatus('speaking');
    if (channel.current?.readyState !== 'open') { queuedSpeech.current = question; return; }
    send({ type: 'response.cancel' });
    send({ type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: question }] } });
    send({ type: 'response.create' });
  }, [send]);

  const execute = useCallback(async (name: string, args: any): Promise<ExecuteResult> => {
    if (name === 'propose_action') {
      const payload = parseActionPayload(args.payload);
      if (!payload) return { proposed: false, error: 'Payload đề xuất không hợp lệ.' };
      const action = { action: String(args.action).trim().toLowerCase().replace(/[-\s]+/g, '_'), payload };
      const speech = 'Tôi đã chuẩn bị xong. Bạn xác nhận để thực hiện nhé?';
      debugAgent('propose_action', { action: action.action, payloadFields: Object.keys(payload) });
      pendingRef.current = action;
      setPending(action);
      setTask((current) => current ? { ...current, phase: 'confirming', question: speech } : current);
      return { proposed: true, action, speech };
    }
    if (name === 'update_activity_draft') {
      const members = Array.isArray(args.memberNames) ? args.memberNames.filter((value: unknown): value is string => typeof value === 'string' && Boolean(value.trim())).map((name: string) => ({ name: name.trim() })) : undefined;
      const patch: ActivityVoiceDraftPatch = { title: typeof args.title === 'string' ? args.title : undefined, description: typeof args.description === 'string' ? args.description : undefined, startsAt: typeof args.startsAt === 'string' ? args.startsAt : args.startsAt === null ? null : undefined, members, receipts: Array.isArray(args.receipts) ? args.receipts : undefined, phase: 'collecting' };
      onActivityDraftPatchRef.current?.(patch);
      return { updated: true, fields: Object.keys(patch).filter((key) => key !== 'phase') };
    }
    if (name === 'update_workflow_draft') {
      const fields: Array<{ label: string; value: string }> = Array.isArray(args.fields)
        ? args.fields.filter((field: any) => typeof field?.label === 'string' && typeof field?.value === 'string').map((field: any) => ({ label: field.label.trim(), value: field.value.trim() }))
        : [];
      const patch: ActivityVoiceWorkflowDraftPatch = {
        surface: args.surface,
        fields,
        missing: Array.isArray(args.missing) ? args.missing.filter((value: unknown): value is string => typeof value === 'string') : [],
        phase: 'collecting',
      };
      onWorkflowDraftPatchRef.current?.(patch);
      return { updated: true, fields: fields.map((field) => field.label) };
    }
    if (name === 'confirm_pending_action') {
      const action = pendingRef.current;
      if (confirmationInFlight.current) return { confirmed: false, speech: 'Tôi đang hoàn tất thao tác trước đó, bạn chờ một chút nhé.' };
      if (!action || !onExecuteActionRef.current) return { confirmed: false, speech: 'Hiện không có thao tác nào đang chờ xác nhận.' };
      confirmationInFlight.current = true;
      pendingRef.current = null;
      debugAgent('confirm_start', { action: action.action });
      try {
        const result = await onExecuteActionRef.current(action);
        lastConfirmationAt.current = Date.now();
        setPending(null);
        setTask((current) => current ? { ...current, phase: 'ready', question: 'Đã hoàn tất thao tác.' } : current);
        debugAgent('confirm_success', { action: action.action });
        return { confirmed: true, result, speech: 'Đã hoàn tất thao tác.' };
      } catch (cause) {
        pendingRef.current = action;
        const message = cause instanceof Error ? cause.message : 'Không thể thực hiện thao tác đã xác nhận.';
        debugAgent('confirm_error', { action: action.action, message });
        onActivityDraftPatchRef.current?.({ phase: 'error', error: message });
        onWorkflowDraftPatchRef.current?.({ phase: 'error', error: message });
        return { confirmed: false, error: true, speech: `Thao tác chưa thực hiện được: ${message}` };
      } finally {
        confirmationInFlight.current = false;
      }
    }
    if (name === 'open_action_surface') { const next = workflowFor(String(args.surface), args.activityId || undefined, args.invoiceId || undefined); setTask(next); setExpanded(false); onOpenSurfaceRef.current(String(args.surface), args.activityId || null, args.invoiceId || null); return { opened: true, workflow: next.type, speech: next.question }; }
    if (name === 'cancel_pending_action') { pendingRef.current = null; setPending(null); setTask(null); return { cancelled: true, speech: 'Đã hủy thao tác này.' }; }
    return { ok: false };
  }, []);

  const confirmPending = useCallback(() => {
    void execute('confirm_pending_action', {}).then((result) => {
      if (result.speech) speak(result.speech);
      else if (channel.current?.readyState === 'open') send({ type: 'response.create' });
    });
  }, [execute, send, speak]);

  const cancelPending = useCallback(() => {
    void execute('cancel_pending_action', {}).then((result) => {
      if (result.speech) speak(result.speech);
    });
  }, [execute, speak]);

  const disconnect = useCallback((hide = true) => {
    connectionGeneration.current += 1;
    if (channel.current?.readyState === 'open') send({ type: 'response.cancel' });
    channel.current?.close();
    peer.current?.close();
    stream.current?.getTracks().forEach((track) => track.stop());
    channel.current = null;
    peer.current = null;
    stream.current = null;
    connecting.current = false;
    queuedSpeech.current = null;
    handledCallIds.current.clear();
    functionArgumentBuffers.current.clear();
    confirmationInFlight.current = false;
    lastConfirmationAt.current = 0;
    lastSpokenText.current = '';
    lastSpokenAt.current = 0;
    if (audioElement.current) { audioElement.current.pause(); audioElement.current.srcObject = null; }
    setAudioBlocked(false);
    attempted.current = !hide;
    setTask(null);
    setPending(null);
    setError('');
    setStatus('idle');
    if (hide) setVisible(false);
  }, [send]);

  const connect = useCallback(async () => {
    if (peer.current || connecting.current) return;
    const generation = connectionGeneration.current;
    connecting.current = true; setStatus('connecting'); setError('');
    try {
      const { clientSecret, model } = await paymatesApi.realtimeClientSecret();
      if (generation !== connectionGeneration.current) return;
      const pc = new RTCPeerConnection();
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (generation !== connectionGeneration.current) { media.getTracks().forEach((track) => track.stop()); pc.close(); return; }
      media.getTracks().forEach((track) => pc.addTrack(track, media));
      stream.current = media;
      pc.ontrack = (event) => { const remoteStream = event.streams[0]; if (remoteStream) playRemoteAudio(remoteStream); };
      const dc = pc.createDataChannel('oai-events'); channel.current = dc;
      dc.onopen = () => {
        setStatus('speaking');
        const snapshot = JSON.stringify({ screen: contextRef.current.screen, selectedActivityId: contextRef.current.selectedActivityId, selectedInvoiceId: contextRef.current.selectedInvoiceId, invoiceDraft: contextRef.current.invoiceDraft || null, activities: contextRef.current.activities.map((item) => ({ id: item.id, title: item.title, invoices: item.invoices?.map((invoice: any) => ({ id: invoice.id, title: invoice.title, code: invoice.code })) })), rules: { writesRequireConfirmation: true, groupsAndIdentitiesAreManualOnly: true } });
        send({ type: 'session.update', session: { type: 'realtime', model, instructions: `${userWorkflowSystemPrompt}\nCONTEXT PAYMATES HIỆN TẠI:\n${snapshot}\nLời chào đầu phiên bằng audio: Xin chào ${userName}, tôi có thể giúp gì cho bạn?`, audio: { input: { turn_detection: { type: 'semantic_vad', create_response: true }, transcription: { model: 'gpt-transcribe', language: 'vi' } }, output: { voice: 'cedar' } }, tools, tool_choice: 'auto' } });
        send({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `Chỉ nói bằng audio: Xin chào ${userName}, tôi có thể giúp gì cho bạn?` }] } });
        send({ type: 'response.create' });
        if (queuedSpeech.current) { const queued = queuedSpeech.current; queuedSpeech.current = null; speak(queued); }
      };
      dc.onmessage = async (event) => {
        let data: any;
        try { data = JSON.parse(event.data); } catch { return; }
        if (data.type === 'input_audio_buffer.speech_started') { setError(''); setStatus('listening'); }
        if (data.type === 'conversation.item.input_audio_transcription.delta') onActivityDraftTranscriptRef.current?.(String(data.delta || ''));
        if (data.type === 'conversation.item.input_audio_transcription.completed') {
          onActivityDraftTranscriptRef.current?.('');
          setStatus('processing');
          setError('⏳ AI đang xử lý câu trả lời...');
          const transcript = String(data.transcript || '').trim();
          if (pendingRef.current && isVoiceConfirmation(transcript)) {
            send({ type: 'response.cancel' });
            setStatus('processing');
            const result = await execute('confirm_pending_action', {});
            if (result.speech) speak(result.speech);
            else if (channel.current?.readyState === 'open') send({ type: 'response.create' });
            return;
          }
          if (pendingRef.current && isVoiceCancellation(transcript)) {
            send({ type: 'response.cancel' });
            const result = await execute('cancel_pending_action', {});
            if (result.speech) speak(result.speech);
            return;
          }
          const next = infer(transcript, contextRef.current);
          if (next) {
            send({ type: 'response.cancel' });
            const result = await execute('open_action_surface', next);
            if (result.speech) speak(result.speech);
          } else if (taskRef.current && transcript) {
            const current = taskRef.current;
            const missing = current.missing.slice(1);
            const question = missing.length ? `Tôi cần biết: ${missing[0]}.` : 'Đã đủ thông tin. Bạn xác nhận để tiếp tục nhé?';
            setTask({ ...current, phase: missing.length ? 'collecting' : 'ready', missing, question });
            speak(question);
          } else if (transcript) {
            speak('Tôi chưa xác định được thao tác. Bạn muốn làm với activity, hóa đơn, chia hóa đơn hay quyết toán?');
          }
        }
        if (data.type === 'response.output_audio_transcript.delta') { setError(''); setStatus('speaking'); }
        if (data.type === 'response.output_audio_transcript.done') { setError(''); setStatus('listening'); }
        if (data.type === 'response.function_call_arguments.delta') {
          const callId = String(data.call_id || '');
          if (callId) functionArgumentBuffers.current.set(callId, `${functionArgumentBuffers.current.get(callId) || ''}${String(data.delta || '')}`);
        }
        if (data.type === 'response.function_call_arguments.done' || data.type === 'response.output_item.done') {
          const item = data.item || data;
          const callId = String(data.call_id || item.call_id || '');
          if ((!item.type || item.type === 'function_call') && (!callId || !handledCallIds.current.has(callId))) {
            setStatus('processing');
            setError('⏳ AI đang xử lý câu trả lời...');
            const rawArguments = String(data.arguments || item.arguments || functionArgumentBuffers.current.get(callId) || '{}');
            let args: Record<string, unknown>;
            try { args = JSON.parse(rawArguments) as Record<string, unknown>; } catch {
              if (data.type === 'response.output_item.done') return;
              if (callId) handledCallIds.current.add(callId);
              functionArgumentBuffers.current.delete(callId);
              send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify({ ok: false, error: 'Function arguments không hợp lệ.' }) } });
              send({ type: 'response.create' });
              return;
            }
            if (callId) handledCallIds.current.add(callId);
            functionArgumentBuffers.current.delete(callId);
            const result = await execute(data.name || item.name, args);
            send({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: callId, output: JSON.stringify(result) } });
            if (result.speech) speak(result.speech); else send({ type: 'response.create' });
          }
        }
      };
      const offer = await pc.createOffer(); await pc.setLocalDescription(offer);
      const answer = await fetch(`https://api.openai.com/v1/realtime/calls?model=${encodeURIComponent(model)}`, { method: 'POST', body: offer.sdp, headers: { Authorization: `Bearer ${clientSecret}`, 'Content-Type': 'application/sdp' } });
      if (generation !== connectionGeneration.current) { media.getTracks().forEach((track) => track.stop()); pc.close(); return; }
      if (!answer.ok) throw new Error(answer.status === 429 ? 'Voice AI đang quá tải, hãy thử lại sau.' : 'Không thể kết nối voice AI.');
      await pc.setRemoteDescription({ type: 'answer', sdp: await answer.text() }); peer.current = pc;
    } catch (cause) { stream.current?.getTracks().forEach((track) => track.stop()); setError(cause instanceof Error ? cause.message : 'Voice AI chưa sẵn sàng.'); setStatus('error'); } finally { connecting.current = false; }
  }, [execute, playRemoteAudio, send, speak, userName]);

  useEffect(() => { if (!attempted.current) { attempted.current = true; void connect(); } }, [connect]);
  useEffect(() => {
    const resumeAudio = () => {
      if (!audioElement.current?.srcObject) return;
      void audioElement.current.play().then(() => { setAudioBlocked(false); setError(''); }).catch(() => undefined);
    };
    window.addEventListener('pointerdown', resumeAudio, { passive: true });
    return () => { window.removeEventListener('pointerdown', resumeAudio); connectionGeneration.current += 1; channel.current?.close(); stream.current?.getTracks().forEach((track) => track.stop()); peer.current?.close(); audioElement.current?.pause(); audioElement.current = null; };
  }, []);
  const image = status === 'listening' ? '/assets/agent/listening.jpg' : status === 'speaking' ? '/assets/agent/smile.jpg' : status === 'error' ? '/assets/agent/agent.jpg' : '/assets/agent/normal.jpg';
  const compact = !expanded;
  if (!visible) return <><div className="h-0" aria-hidden="true" /><button type="button" onClick={() => { setVisible(true); attempted.current = false; void connect(); }} className="fixed left-1/2 top-24 z-[30] flex h-14 w-14 -translate-x-1/2 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-[#00463b] shadow-xl" aria-label="Mở PayMates Agent"><img src={image} alt="PayMates Agent" className="h-full w-full object-cover" /></button></>;
  return <><div className="h-[250px] w-full" aria-hidden="true" /><AgentStage image={image} status={status} error={error} task={task} pending={pending} expanded={expanded} setExpanded={setExpanded} disconnect={disconnect} connect={connect} confirmPending={confirmPending} cancelPending={cancelPending} /></>;
  // @ts-expect-error Legacy Agent UI retained below for reference during rollout.
  return <div className="fixed right-5 top-24 z-[80] w-[min(410px,calc(100vw-2rem))]"><div className={`relative overflow-hidden rounded-[24px] border-2 border-[#0d765f]/25 bg-white shadow-2xl ${compact ? 'p-4' : 'p-6'}`}><div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#00463b] via-[#42bfa1] to-[#f2b84b]" /><div className="flex items-center justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><div className={`h-14 w-14 shrink-0 overflow-hidden rounded-2xl border-2 border-[#b8e8dc] bg-[#F0FDF9] shadow-md ${status === 'listening' ? 'ring-4 ring-[#42bfa1]/25' : ''}`}><img src={image} alt="PayMates AI Agent" className="h-full w-full object-cover" /></div><div className="min-w-0"><p className="truncate text-sm font-bold text-slate-900">PayMates AI Agent</p><p className="text-xs font-medium text-[#0d765f]">{error || (status === 'connecting' ? 'Đang kết nối voice' : status === 'listening' ? 'Đang lắng nghe bạn' : status === 'speaking' ? 'Agent đang nói' : 'Trợ lý tài chính của bạn')}</p></div></div><div className="flex items-center gap-1"><button type="button" onClick={() => setExpanded((value) => !value)} className="rounded-lg p-1 text-slate-400 hover:bg-[#F0FDF9]" aria-label="Thu nhỏ hoặc mở rộng Agent"><span className="material-symbols-outlined text-[18px]">{compact ? 'open_in_full' : 'close_fullscreen'}</span></button><button type="button" onClick={() => disconnect(true)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100" aria-label="Tắt Agent"><span className="material-symbols-outlined text-[18px]">close</span></button></div></div>{!compact && <div className="mt-4 rounded-2xl bg-gradient-to-br from-[#F0FDF9] to-[#fff8e8] p-3 text-center text-sm text-slate-600">Tôi đang đồng hành cùng bạn trong toàn bộ thao tác PayMates.</div>}{task && <div className="mt-3 rounded-2xl bg-[#F0FDF9] p-3 text-left"><p className="text-xs font-bold uppercase tracking-wide text-[#00463b]">{task.type.replaceAll('_', ' ')}</p><p className="mt-1 text-sm text-slate-700">{task.question}</p>{task.missing.length > 0 && <p className="mt-2 text-[11px] text-slate-500">Còn thiếu: {task.missing.join(' · ')}</p>}</div>}{pending && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Đang chờ xác nhận: <strong>{pending.action}</strong></p>}{(status === 'idle' || status === 'error') && <button type="button" onClick={() => void connect()} className="mt-3 w-full rounded-xl bg-[#00463b] px-4 py-2.5 text-sm font-semibold text-white">Bắt đầu lại với Agent</button>}</div></div>;
}
