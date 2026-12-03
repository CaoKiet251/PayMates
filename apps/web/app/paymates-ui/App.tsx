'use client';

import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
  Activity,
  Invoice,
  SavedGroup,
  SavedIdentity,
  ScreenId,
  ToastNotification,
  MemberSettlement,
  ActivityStatus,
} from './types';
import {
  INITIAL_ACTIVITIES,
  INITIAL_GROUPS,
  INITIAL_IDENTITIES,
  formatVnd,
  getInitials,
} from './data/seedData';
import { AuthScreen } from './screens/AuthScreen';
import { OverviewScreen } from './screens/OverviewScreen';
import { ActivityDetailScreen } from './screens/ActivityDetailScreen';
import { InvoiceDetailScreen } from './screens/InvoiceDetailScreen';
import { GroupsScreen } from './screens/GroupsScreen';
import { PublicViewScreen } from './screens/PublicViewScreen';
import { AgentPanel } from './agent/AgentPanel';
import { matchPeople } from './agent/draft';
import { AiCreateActivityModal } from './components/AiCreateActivityModal';
import { AiVoiceCreateActivityScreen } from './components/AiVoiceCreateActivityScreen';
import { AiVoiceWorkflowScreen } from './components/AiVoiceWorkflowScreen';
import { AiInvoiceDraft, ActivityVoiceDraft, ActivityVoiceDraftPatch, ActivityVoiceWorkflowDraft, ActivityVoiceWorkflowDraftPatch, EMPTY_ACTIVITY_VOICE_DRAFT } from './agent/activityDraft';
import { OcrAddInvoiceModal } from './components/OcrAddInvoiceModal';
import { VietQrModal } from './components/VietQrModal';
import { BootSkeleton } from './components/PageSkeletons';
import { paymatesApi, ApiActivityDetail, ApiGroup, ApiPerson, ApiSummary, ApiError } from './api';
import { AssistantDock } from './agent/AssistantDock';
import type { ApiActivity } from './api';
import { AiAgentDock } from './agent/AiAgentDock';

type ActivityTab = 'members' | 'invoices';
type GroupsTab = 'groups' | 'identities';
type NavigationSnapshot = {
  screen: Exclude<ScreenId, 'auth'>;
  selectedActivityId?: string;
  selectedInvoiceId?: string;
  activityTab?: ActivityTab;
  groupsTab?: GroupsTab;
};

const NAVIGATION_STORAGE_KEY = 'paymates_navigation';

function readRouteNavigation(): Partial<NavigationSnapshot> {
  if (typeof window === 'undefined') return {};
  const parts = window.location.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts[0] !== 'app') return {};
  if (parts[1] === 'groups') return { screen: 'groups' };
  if (parts[1] === 'activities' && parts[2]) {
    if (parts[3] === 'invoices' && parts[4]) {
      return { screen: 'invoice-detail', selectedActivityId: parts[2], selectedInvoiceId: parts[4] };
    }
    return { screen: 'activity-detail', selectedActivityId: parts[2] };
  }
  return { screen: 'overview' };
}

function adminPath(snapshot: NavigationSnapshot) {
  if (snapshot.screen === 'groups') return '/app/groups';
  if (snapshot.screen === 'activity-detail' && snapshot.selectedActivityId) {
    return `/app/activities/${encodeURIComponent(snapshot.selectedActivityId)}`;
  }
  if (snapshot.screen === 'invoice-detail' && snapshot.selectedActivityId && snapshot.selectedInvoiceId) {
    return `/app/activities/${encodeURIComponent(snapshot.selectedActivityId)}/invoices/${encodeURIComponent(snapshot.selectedInvoiceId)}`;
  }
  return '/app';
}

function readNavigationSnapshot(): NavigationSnapshot {
  const fallback: NavigationSnapshot = { screen: 'overview', activityTab: 'invoices', groupsTab: 'groups' };
  try {
    const raw = window.sessionStorage.getItem(NAVIGATION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<NavigationSnapshot>;
    const validScreens: ScreenId[] = ['overview', 'activity-detail', 'invoice-detail', 'groups', 'public-view'];
    return {
      ...fallback,
      ...parsed,
      screen: validScreens.includes(parsed.screen as ScreenId) ? parsed.screen as NavigationSnapshot['screen'] : 'overview',
      activityTab: parsed.activityTab === 'members' ? 'members' : 'invoices',
      groupsTab: parsed.groupsTab === 'identities' ? 'identities' : 'groups',
    };
  } catch {
    return fallback;
  }
}

function clearNavigationSnapshot() {
  try { window.sessionStorage.removeItem(NAVIGATION_STORAGE_KEY); } catch { /* storage may be unavailable */ }
}

function mapPerson(person: ApiPerson): SavedIdentity {
  const name = person.name || person.displayName;
  return {
    id: person.id,
    code: `#PER-${person.id.slice(-4)}`,
    name,
    initials: getInitials(name),
    phone: person.phone || '',
    bank: person.bank || '',
    accountNumber: person.accountNumber || '',
    accountHolder: person.accountHolder || name.toUpperCase(),
    status: 'settled',
  };
}

function mapGroup(group: ApiGroup): SavedGroup {
  return { id: group.id, name: group.name, description: group.description || '', emoji: group.emoji || '👥', memberCount: group.memberCount, memberNames: group.memberNames };
}

function mapActivity(detail: ApiActivityDetail, summary?: ApiSummary): Activity {
  const summaryMembers = new Map((summary?.members || []).map((member) => [member.id, member]));
  const detailMembers = Array.isArray(detail.members) ? detail.members : [];
  const members = detailMembers.map<MemberSettlement>((member) => {
    const totals = summaryMembers.get(member.id);
    const paidStatus = (totals?.paidStatus || (member.role === 'organizer' ? 'organizer' : 'unpaid')) as MemberSettlement['paidStatus'];
    return { id: member.id, name: member.name, initials: member.initials, phone: member.phone || '', role: member.role as 'organizer' | 'member', advancePaid: totals?.advancePaid || 0, shouldPay: totals?.shouldPay || 0, netBalance: totals?.netBalance || 0, amountDue: totals?.amountDue, active: member.status !== 'removed', paidStatus };
  });
  if (members.length === 0 && detail.organizer?.id) {
    members.push({
      id: detail.organizer.id,
      name: detail.organizer.name,
      initials: getInitials(detail.organizer.name),
      phone: detail.organizer.phone || '',
      role: 'organizer',
      advancePaid: 0,
      shouldPay: 0,
      netBalance: 0,
      paidStatus: 'organizer',
    });
  }
  const invoices = detail.invoices.map((invoice) => ({
    id: invoice.id, code: invoice.code, title: invoice.title, merchantName: invoice.merchantName || undefined, amount: invoice.amount, imageUrl: invoice.imageUrl || undefined,
    payerId: invoice.payerId, payerName: invoice.payerName, participantIds: invoice.participantIds, status: invoice.status as 'approved' | 'clarification', icon: 'receipt_long',
    items: invoice.items.map((item) => ({ id: item.id, name: item.name, amount: item.amount, participantIds: item.participantIds, icon: 'restaurant' })),
  }));
  const organizer = members.find((member) => member.role === 'organizer') || members[0];
  const needToRecover = members.reduce((sum, member) => sum + (member.amountDue ?? 0), 0);
  const collectedAmount = members.reduce((sum, member) => sum + Math.max(0, -member.netBalance - (member.amountDue ?? 0)), 0);
  return {
    id: detail.id, title: detail.title, groupName: detail.description || 'Hoạt động PayMates', dateRange: detail.startsAt ? new Date(detail.startsAt).toLocaleDateString('vi-VN') : 'Chưa đặt ngày',
    organizerName: detail.organizer.name, organizerPhone: detail.organizer.phone || '', bankName: detail.bankName || '', bankAccount: detail.bankAccount || '', bankHolder: detail.bankHolder || '', shareSlug: `/p/${detail.id}`,
    status: detail.status as ActivityStatus, icon: 'receipt_long', totalCost: summary?.totalCost ?? detail.totalCost, advancePaid: organizer?.advancePaid || 0, needToRecover, collectedAmount, canSendZaloReminders: detail.canSendZaloReminders,
    canManagePaymentAccount: detail.canManagePaymentAccount, paymentReady: summary?.paymentReady,
    settledCount: summary?.settledCount || members.filter((member) => member.paidStatus !== 'unpaid').length, totalMembers: members.length, progressPercent: Math.round(((summary?.settledCount || 0) / Math.max(1, members.length)) * 100), members, invoices,
  };
}

function recalculateActivityMetrics(activity: Activity): Activity {
  const memberTotals = new Map<string, { advancePaid: number; shouldPay: number }>();
  activity.members.forEach((m) => {
    memberTotals.set(m.id, { advancePaid: 0, shouldPay: 0 });
  });

  let totalCost = 0;
  activity.invoices.forEach((inv) => {
    totalCost += inv.amount;
    const payerEntry = memberTotals.get(inv.payerId);
    if (payerEntry) {
      payerEntry.advancePaid += inv.amount;
    }
    if (inv.items.length > 0) {
      inv.items.forEach((it) => {
        const parts = it.participantIds.length > 0 ? it.participantIds : inv.participantIds;
        const share = it.amount / Math.max(1, parts.length);
        parts.forEach((pid) => {
          const entry = memberTotals.get(pid);
          if (entry) entry.shouldPay += share;
        });
      });
    } else {
      const share = inv.amount / Math.max(1, inv.participantIds.length);
      inv.participantIds.forEach((pid) => {
        const entry = memberTotals.get(pid);
        if (entry) entry.shouldPay += share;
      });
    }
  });

  const updatedMembers = activity.members.map((m) => {
    const calc = memberTotals.get(m.id) || { advancePaid: m.advancePaid, shouldPay: m.shouldPay };
    const adv = Math.round(calc.advancePaid);
    const shp = Math.round(calc.shouldPay);
    return {
      ...m,
      advancePaid: adv,
      shouldPay: shp,
      netBalance: adv - shp,
    };
  });

  const organizer = updatedMembers[0];
  let needToRecover = 0;
  let collectedAmount = 0;
  let settledCount = 0;

  updatedMembers.forEach((m) => {
    if (m.paidStatus === 'organizer' || m.paidStatus === 'paid' || m.paidStatus === 'settled') {
      settledCount += 1;
      if (m.netBalance < 0 && (m.paidStatus === 'paid' || m.paidStatus === 'settled')) {
        collectedAmount += Math.abs(m.netBalance);
      }
    } else if (m.netBalance < 0) {
      needToRecover += Math.abs(m.netBalance);
    }
  });

  const hasClarification = activity.invoices.some((inv) => inv.status === 'clarification');
  const nextStatus = hasClarification
    ? 'clarification'
    : needToRecover === 0
    ? 'completed'
    : activity.status === 'clarification'
    ? 'settlement'
    : activity.status;

  return {
    ...activity,
    status: nextStatus,
    totalCost,
    advancePaid: organizer ? organizer.advancePaid : totalCost,
    needToRecover,
    collectedAmount,
    settledCount,
    totalMembers: Math.max(activity.totalMembers, updatedMembers.length),
    progressPercent: Math.round((settledCount / Math.max(1, updatedMembers.length)) * 100),
    members: updatedMembers,
  };
}

interface PaymatesAppProps {
  publicActivityId?: string;
}

export default function App({ publicActivityId }: PaymatesAppProps = {}) {
  const routeNavigation = useMemo(() => readRouteNavigation(), []);
  const [screen, setScreen] = useState<ScreenId>(publicActivityId ? 'public-view' : routeNavigation.screen || 'auth');
  const [isRestoringSession, setIsRestoringSession] = useState(true);
  const [restoreTarget, setRestoreTarget] = useState<Exclude<ScreenId, 'auth'>>(publicActivityId ? 'public-view' : 'overview');
  const [bootError, setBootError] = useState<string | null>(null);
  const [activityTab, setActivityTab] = useState<ActivityTab>('invoices');
  const [groupsTab, setGroupsTab] = useState<GroupsTab>('groups');
  const [userName, setUserName] = useState('Minh Trí');
  const [activities, setActivities] = useState<Activity[]>(INITIAL_ACTIVITIES);
  const [selectedActivityId, setSelectedActivityId] = useState<string>(routeNavigation.selectedActivityId || 'dalat');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(routeNavigation.selectedInvoiceId || 'inv-2');
  const [savedGroups, setSavedGroups] = useState<SavedGroup[]>(INITIAL_GROUPS);
  const [savedIdentities, setSavedIdentities] = useState<SavedIdentity[]>(INITIAL_IDENTITIES);

  // Global Modals
  const [agent, setAgent] = useState<{ intent: 'create_activity' | 'add_invoice'; activityId?: string; minimized: boolean }>();
  const [voiceEntryIntent, setVoiceEntryIntent] = useState<'assistant' | 'create_activity'>('assistant');
  const [advancedVoiceAgent, setAdvancedVoiceAgent] = useState(false);
  const [voiceAgentRequest, setVoiceAgentRequest] = useState(0);
  const [actorId, setActorId] = useState('');
  const [ocrInitialText, setOcrInitialText] = useState('');
  const [aiCreateOpen, setAiCreateOpen] = useState(false);
  const [aiCreatePrompt, setAiCreatePrompt] = useState('');
  const [voiceCreateOpen, setVoiceCreateOpen] = useState(false);
  const [voiceActivityDraft, setVoiceActivityDraft] = useState<ActivityVoiceDraft>(EMPTY_ACTIVITY_VOICE_DRAFT);
  const [voiceWorkflowOpen, setVoiceWorkflowOpen] = useState(false);
  const [voiceWorkflowDraft, setVoiceWorkflowDraft] = useState<ActivityVoiceWorkflowDraft | null>(null);
  const [aiInvoiceDraft, setAiInvoiceDraft] = useState<AiInvoiceDraft | null>(null);

  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrInitialFile, setOcrInitialFile] = useState<File | null>(null);
  const [ocrTargetActivityId, setOcrTargetActivityId] = useState<string>('dalat');

  const [vietQr, setVietQr] = useState<{
    isOpen: boolean;
    amountText: string;
    payerText: string;
    memo?: string;
  }>({
    isOpen: false,
    amountText: '2.240.000 ₫',
    payerText: 'Nhóm du lịch Đà Lạt',
  });

  const [toast, setToast] = useState<ToastNotification | null>(null);

  const loadWorkspace = useCallback(async () => {
    const [groupResponse, peopleResponse, activityResponse, session] = await Promise.all([
      paymatesApi.groups(),
      paymatesApi.people(),
      paymatesApi.activities(),
      paymatesApi.me(),
    ]);
    setActorId(session.person.id);
    setUserName(session.person.name);
    const loadedActivities = await Promise.all(activityResponse.items.map(async (activity) => {
      const [detail, summary] = await Promise.all([paymatesApi.activity(activity.id), paymatesApi.summary(activity.id)]);
      return mapActivity(detail, summary);
    }));
    setSavedGroups(groupResponse.items.map(mapGroup));
    setSavedIdentities(peopleResponse.items.map(mapPerson));
    setActivities(loadedActivities);
    if (loadedActivities[0]) setSelectedActivityId(loadedActivities[0].id);
    return loadedActivities;
  }, []);

  const restoreSession = useCallback(async () => {
    if (publicActivityId) {
      setRestoreTarget('public-view');
      setBootError(null);
      setIsRestoringSession(true);
      try {
        const [detail, summary] = await Promise.all([
          paymatesApi.activity(publicActivityId),
          paymatesApi.summary(publicActivityId),
        ]);
        const publicActivity = mapActivity(detail, summary);
        setActivities([publicActivity]);
        setSelectedActivityId(publicActivity.id);
        setScreen('public-view');
      } catch (error) {
        setBootError(error instanceof ApiError && error.status === 404
          ? 'Hoạt động không tồn tại hoặc liên kết đã hết hiệu lực.'
          : 'Không thể tải bảng quyết toán công khai.');
      } finally {
        setIsRestoringSession(false);
      }
      return;
    }

    const storedSnapshot = readNavigationSnapshot();
    const snapshot: NavigationSnapshot = routeNavigation.screen
      ? { ...storedSnapshot, ...routeNavigation } as NavigationSnapshot
      : storedSnapshot;
    setRestoreTarget(snapshot.screen);
    setActivityTab(snapshot.activityTab || 'invoices');
    setGroupsTab(snapshot.groupsTab || 'groups');
    setBootError(null);

    if (!window.localStorage.getItem('paymates_access_token')) {
      setScreen('auth');
      setIsRestoringSession(false);
      return;
    }

    setIsRestoringSession(true);
    try {
      const loadedActivities = await loadWorkspace();
      const selectedActivity = snapshot.selectedActivityId && loadedActivities.some((item) => item.id === snapshot.selectedActivityId)
        ? snapshot.selectedActivityId
        : loadedActivities[0]?.id;
      const selectedActivityData = loadedActivities.find((item) => item.id === selectedActivity);
      const selectedInvoice = snapshot.selectedInvoiceId && selectedActivityData?.invoices.some((item) => item.id === snapshot.selectedInvoiceId)
        ? snapshot.selectedInvoiceId
        : selectedActivityData?.invoices[0]?.id;
      if (selectedActivity) setSelectedActivityId(selectedActivity);
      if (selectedInvoice) setSelectedInvoiceId(selectedInvoice);
      const validScreen = snapshot.screen === 'activity-detail' && !selectedActivity
        ? 'overview'
        : snapshot.screen === 'invoice-detail' && (!selectedActivity || !selectedInvoice)
          ? 'overview'
          : snapshot.screen;
      setScreen(validScreen);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        window.localStorage.removeItem('paymates_access_token');
        window.localStorage.removeItem('paymates_refresh_token');
        clearNavigationSnapshot();
        setScreen('auth');
        setBootError(null);
      } else {
        setBootError('Không thể tải dữ liệu workspace.');
      }
    } finally {
      setIsRestoringSession(false);
    }
  }, [loadWorkspace, publicActivityId, routeNavigation]);

  useEffect(() => { void restoreSession(); }, [restoreSession]);

  useEffect(() => {
    if (isRestoringSession || screen === 'auth') return;
    const snapshot: NavigationSnapshot = { screen, selectedActivityId, selectedInvoiceId, activityTab, groupsTab };
    try { window.sessionStorage.setItem(NAVIGATION_STORAGE_KEY, JSON.stringify(snapshot)); } catch { /* storage may be unavailable */ }
    if (!publicActivityId && !window.location.pathname.startsWith('/p/')) {
      const nextPath = adminPath(snapshot);
      if (window.location.pathname !== nextPath) window.history.replaceState({}, '', nextPath);
    }
  }, [isRestoringSession, screen, selectedActivityId, selectedInvoiceId, activityTab, groupsTab, publicActivityId]);

  const notify = useCallback(
    (
      message: string,
      icon = 'check_circle',
      variant: 'default' | 'success' | 'error' = 'default'
    ) => {
      const id = Date.now();
      setToast({ id, message, icon, variant });
      setTimeout(() => {
        setToast((prev) => (prev?.id === id ? null : prev));
      }, 3600);
    },
    []
  );

  const currentActivity =
    activities.find((a) => a.id === selectedActivityId) || activities[0];
  const currentInvoice = currentActivity?.invoices.find((inv) => inv.id === selectedInvoiceId) ||
    currentActivity?.invoices[0];

  const handleOpenActivityDetail = async (activityId: string) => {
    setSelectedActivityId(activityId);
    try {
      const [detail, summary] = await Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]);
      setActivities((prev) => prev.map((activity) => activity.id === activityId ? mapActivity(detail, summary) : activity));
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không tải được hoạt động.', 'error', 'error');
    }
    setScreen('activity-detail');
  };

  const handleOpenPublicView = async (activityId: string) => {
    const activity = activities.find((item) => item.id === activityId);
    if (!activity) return;
    try {
      const [detail, summary] = await Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]);
      setActivities((previous) => previous.map((item) => item.id === activityId ? mapActivity(detail, summary) : item));
      window.history.pushState({}, '', activity.shareSlug);
      setSelectedActivityId(activityId);
      setScreen('public-view');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không tải được bảng quyết toán.', 'error', 'error');
    }
  };

  const handleOpenInvoiceDetail = (invoiceId: string) => {
    setSelectedInvoiceId(invoiceId);
    setScreen('invoice-detail');
  };

  const handleCreateActivity = async (newActivity: Activity): Promise<boolean> => {
    try {
      const personIds: string[] = [];
      const personIdByUiId = new Map<string, string>();
      const personIdByName = new Map<string, string>();
      for (const member of newActivity.members) {
        const existing = savedIdentities.find((person) => person.name === member.name);
        if (existing) personIds.push(existing.id);
        else {
          const created = await paymatesApi.createPerson({ displayName: member.name, phone: member.phone });
          personIds.push(created.id);
          setSavedIdentities((prev) => [mapPerson(created), ...prev]);
          personIdByName.set(member.name.toLowerCase(), created.id);
        }
        const resolvedId = existing?.id || personIdByName.get(member.name.toLowerCase()) || personIds[personIds.length - 1];
        personIdByUiId.set(member.id, resolvedId);
        personIdByName.set(member.name.toLowerCase(), resolvedId);
      }
      const receipts = newActivity.invoices.map((invoice) => ({
        code: invoice.code,
        title: invoice.title,
        merchantName: invoice.merchantName,
        amount: invoice.amount,
        payerId: personIdByUiId.get(invoice.payerId) || personIdByName.get(invoice.payerName.toLowerCase()) || personIds[0],
        status: invoice.status === 'clarification' ? 'CLARIFICATION' : 'APPROVED',
        participantIds: invoice.participantIds.map((id) => personIdByUiId.get(id)).filter(Boolean),
        items: invoice.items.map((item) => ({ name: item.name, amount: item.amount, participantIds: item.participantIds.map((id) => personIdByUiId.get(id)).filter(Boolean) })),
      }));
      const created = await paymatesApi.createActivity({ title: newActivity.title, description: newActivity.groupName, personIds, receipts, clientRequestId: crypto.randomUUID() });
      const [detail, summary] = await Promise.all([paymatesApi.activity(created.id), paymatesApi.summary(created.id)]);
      const persisted = mapActivity(detail, summary);
      setActivities((prev) => [persisted, ...prev]);
      setSelectedActivityId(persisted.id);
      setScreen('overview');
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không tạo được hoạt động.', 'error', 'error');
      return false;
    }
  };

  const handleSaveInvoice = async (newInvoice: Invoice, isDraft = false) => {
    try {
      await paymatesApi.createReceipt(ocrTargetActivityId, {
        code: newInvoice.code,
        title: newInvoice.title,
        merchantName: newInvoice.merchantName,
        amount: newInvoice.amount,
        payerId: newInvoice.payerId,
        status: isDraft ? 'CLARIFICATION' : 'APPROVED',
        participantIds: newInvoice.participantIds,
        items: newInvoice.items.map((item) => ({ name: item.name, amount: item.amount, participantIds: item.participantIds })),
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không lưu được hóa đơn.', 'error', 'error');
      return false;
    }
    try {
      const [detail, summary] = await Promise.all([paymatesApi.activity(ocrTargetActivityId), paymatesApi.summary(ocrTargetActivityId)]);
      setActivities((prev) => prev.map((act) => act.id === ocrTargetActivityId ? mapActivity(detail, summary) : act));
    } catch {
      notify('Đã lưu hóa đơn. Tải lại hoạt động để xem số dư mới.', 'info');
      return true;
    }
    notify(
      isDraft
        ? `Đã lưu bản nháp hóa đơn "${newInvoice.title}"`
        : `Đã thêm ${newInvoice.title} (${formatVnd(newInvoice.amount)}) vào bảng quyết toán!`,
      'check_circle',
      'success'
    );
    if (screen === 'groups') {
      setSelectedActivityId(ocrTargetActivityId);
      setScreen('activity-detail');
    }
    return true;
  };

  const handleMarkMemberPaid = async (activityId: string, memberId: string) => {
    try {
      await paymatesApi.markMemberPaid(activityId, memberId);
      const [detail, summary] = await Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]);
      const updated = mapActivity(detail, summary);
      setActivities((previous) => previous.map((item) => item.id === activityId ? updated : item));
      notify('Đã ghi nhận thanh toán.', 'verified', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không cập nhật được trạng thái thanh toán.', 'error', 'error');
    }
  };

  const handleResolveClarification = async (
    activityId: string,
    invoiceId: string,
    chosenIds: string[]
  ) => {
    const activity = activities.find((item) => item.id === activityId);
    const invoice = activity?.invoices.find((item) => item.id === invoiceId);
    if (!activity || !invoice) return;
    const validChosenIds = activity.members.map((member) => member.id).filter((id) => chosenIds.includes(id));
    if (validChosenIds.length === 0) return;
    try {
      await paymatesApi.updateReceipt(invoiceId, { status: 'APPROVED', participantIds: validChosenIds, items: invoice.items.map((item) => ({ name: item.name, amount: item.amount, participantIds: validChosenIds })) });
      const [detail, summary] = await Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]);
      setActivities((prev) => prev.map((item) => item.id === activityId ? mapActivity(detail, summary) : item));
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không lưu được phương án phân bổ.', 'error', 'error');
      return;
    }
    setActivities((prev) =>
      prev.map((act) => {
        if (act.id !== activityId) return act;
        const chosenIds = validChosenIds;
        const nextInvoices = act.invoices.map((inv) => {
          if (inv.id !== invoiceId) return inv;
          const perPerson = Math.round(inv.amount / Math.max(1, chosenIds.length));
          return {
            ...inv,
            status: 'approved' as const,
            participantIds: validChosenIds,
            perPersonNote: `${perPerson.toLocaleString('vi-VN')} ₫ / người (${chosenIds.length} người)`,
            items: inv.items.map((it) => ({ ...it, participantIds: validChosenIds })),
          };
        });
        return recalculateActivityMetrics({
          ...act,
          aiNoticeTitle: 'Đã khóa phương án phân bổ',
          aiNoticeDesc: validChosenIds.length > 0
            ? 'Đã áp dụng chia đều toàn đoàn cho hóa đơn làm rõ.'
            : 'Đã áp dụng tách riêng 3 người tham gia cho hóa đơn làm rõ.',
          invoices: nextInvoices,
        });
      })
    );
    notify('Đã áp dụng phương án AI & khóa số liệu đối soát!', 'check_circle', 'success');
  };

  const handleToggleItemParticipant = async (
    activityId: string,
    invoiceId: string,
    itemId: string,
    memberId: string
  ) => {
    const activity = activities.find((item) => item.id === activityId);
    const invoice = activity?.invoices.find((item) => item.id === invoiceId);
    if (!invoice) return;
    const item = invoice.items.find((entry) => entry.id === itemId);
    if (!item) return;
    const nextItemIds = item.participantIds.includes(memberId) ? item.participantIds.filter((id) => id !== memberId) : [...item.participantIds, memberId];
    if (nextItemIds.length === 0) { notify('Mỗi món phải có ít nhất 1 người chịu chi phí.', 'warning', 'error'); return; }
    const nextItems = invoice.items.map((entry) => entry.id === itemId ? { ...entry, participantIds: nextItemIds } : entry);
    try {
      await paymatesApi.updateReceipt(invoiceId, { participantIds: Array.from(new Set(nextItems.flatMap((entry) => entry.participantIds))), items: nextItems.map((entry) => ({ name: entry.name, amount: entry.amount, participantIds: entry.participantIds })) });
      const [detail, summary] = await Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]);
      setActivities((prev) => prev.map((entry) => entry.id === activityId ? mapActivity(detail, summary) : entry));
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không lưu được người chịu món.', 'error', 'error');
    }
    return;
    /* Local calculation retained below for reference only. */
    setActivities((prev) =>
      prev.map((act) => {
        if (act.id !== activityId) return act;
        const nextInvoices = act.invoices.map((inv) => {
          if (inv.id !== invoiceId) return inv;
          const nextItems = inv.items.map((it) => {
            if (it.id !== itemId) return it;
            const exists = it.participantIds.includes(memberId);
            if (exists && it.participantIds.length === 1) {
              notify('Mỗi món phải có ít nhất 1 người chịu chi phí.', 'warning', 'error');
              return it;
            }
            const nextIds = exists
              ? it.participantIds.filter((id) => id !== memberId)
              : [...it.participantIds, memberId];
            return { ...it, participantIds: nextIds };
          });
          const allParticipants = Array.from(
            new Set(nextItems.flatMap((it) => it.participantIds))
          );
          return { ...inv, items: nextItems, participantIds: allParticipants };
        });
        return recalculateActivityMetrics({ ...act, invoices: nextInvoices });
      })
    );
  };

  const handleOpenOcrFromGroup = async (group: SavedGroup) => {
    try {
      const personIds: string[] = [];
      for (const name of group.memberNames) {
        const existing = savedIdentities.find((person) => person.name === name);
        if (existing) personIds.push(existing.id);
        else {
          const created = await paymatesApi.createPerson({ displayName: name });
          personIds.push(created.id);
          setSavedIdentities((prev) => [mapPerson(created), ...prev]);
        }
      }
      const created = await paymatesApi.createActivity({ title: `Hoạt động ${group.name}`, description: group.name, groupId: group.id, personIds });
      const [detail, summary] = await Promise.all([paymatesApi.activity(created.id), paymatesApi.summary(created.id)]);
      setActivities((prev) => [mapActivity(detail, summary), ...prev]);
      setSelectedActivityId(created.id);
      setOcrTargetActivityId(created.id);
      setOcrInitialFile(null);
      setOcrOpen(true);
      notify(`Đã chuẩn bị sổ chi tiêu cho "${group.name}". Vui lòng quét hóa đơn đầu tiên!`, 'receipt_long');
      return;
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Không tạo được hoạt động từ nhóm.', 'error', 'error');
      return;
    }
    const newActId = `act-${Date.now()}`;
    const members = group.memberNames.map((name, idx) => ({
      id: `gm-${idx}`,
      name,
      initials: getInitials(name),
      phone: savedIdentities.find((i) => i.name === name)?.phone || '0903 123 456',
      role: (idx === 0 ? 'organizer' : 'member') as 'organizer' | 'member',
      advancePaid: 0,
      shouldPay: 0,
      netBalance: 0,
      paidStatus: (idx === 0 ? 'organizer' : 'unpaid') as 'organizer' | 'unpaid',
    }));

    const newAct: Activity = {
      id: newActId,
      title: `Hoạt động ${group.name}`,
      groupName: `${group.name} (${group.memberNames.length} thành viên)`,
      dateRange: 'Hôm nay',
      organizerName: members[0]?.name || userName,
      organizerPhone: '0903 123 456',
      bankName: '',
      bankAccount: '',
      bankHolder: '',
      shareSlug: `/p/${group.id}-${Math.floor(100 + Math.random() * 900)}`,
      status: 'active',
      icon: 'receipt_long',
      totalCost: 0,
      advancePaid: 0,
      needToRecover: 0,
      collectedAmount: 0,
      settledCount: 1,
      totalMembers: members.length,
      progressPercent: Math.round((1 / Math.max(1, members.length)) * 100),
      aiNoticeTitle: 'Khởi tạo từ nhóm đã lưu',
      aiNoticeDesc: `Đã tải sẵn ${members.length} thành viên của nhóm ${group.name}.`,
      members,
      invoices: [],
    };

    setActivities((prev) => [newAct, ...prev]);
    setOcrTargetActivityId(newActId);
    setOcrInitialFile(null);
    setOcrOpen(true);
    notify(`Đã chuẩn bị sổ chi tiêu cho "${group.name}". Vui lòng quét hóa đơn đầu tiên!`, 'receipt_long');
  };

  if (isRestoringSession || bootError) {
    return (
      <div className="relative">
        <BootSkeleton screen={restoreTarget} />
        {bootError && (
          <div className="fixed inset-x-4 top-1/2 z-[60] mx-auto max-w-md -translate-y-1/2 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-amber-700"><span className="material-symbols-outlined">cloud_off</span></div>
            <h2 className="font-headline text-lg font-semibold text-slate-900">Dữ liệu chưa sẵn sàng</h2>
            <p className="mt-2 text-sm text-slate-500">Kiểm tra kết nối rồi thử tải lại workspace.</p>
            <button type="button" onClick={() => void restoreSession()} className="mt-5 rounded-xl bg-[#00463b] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0d5f52]">Thử lại</button>
          </div>
        )}
      </div>
    );
  }

  if (
    ((screen === 'activity-detail' || screen === 'public-view') && !currentActivity) ||
    (screen === 'invoice-detail' && (!currentActivity || !currentInvoice))
  ) {
    return (
      <div className="min-h-screen bg-[#f8f9ff] flex items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <span className="material-symbols-outlined text-4xl text-amber-600">inventory_2</span>
          <h2 className="mt-3 text-lg font-semibold text-slate-900">Hoạt động không còn khả dụng</h2>
          <p className="mt-2 text-sm text-slate-500">Dữ liệu có thể đã bị xóa hoặc phiên điều hướng đã cũ.</p>
          <button type="button" onClick={() => setScreen('overview')} className="mt-5 rounded-xl bg-[#00463b] px-5 py-2.5 text-sm font-semibold text-white">
            Về danh sách hoạt động
          </button>
        </div>
      </div>
    );
  }

  const targetActivity = activities.find((a) => a.id === ocrTargetActivityId) || currentActivity;
  const agentActivity = activities.find(({ id }) => id === agent?.activityId);
  const openAgent = (activityId?: string) => {
    setAgent((current) => current
      ? { ...current, minimized: false }
      : { intent: activityId ? 'add_invoice' : 'create_activity', activityId, minimized: false });
  };

  const openVoiceAgent = (entryIntent: 'assistant' | 'create_activity') => {
    setVoiceEntryIntent(entryIntent);
    setAdvancedVoiceAgent(false);
    setVoiceAgentRequest((request) => request + 1);
  };

  const closeVoiceAgent = () => {
    setVoiceAgentRequest(0);
    setVoiceCreateOpen(false);
    setVoiceWorkflowOpen(false);
    setVoiceWorkflowDraft(null);
    setAiInvoiceDraft(null);
  };

  const handleLogout = async () => {
    await paymatesApi.logout(window.localStorage.getItem('paymates_refresh_token') || undefined);
    window.localStorage.removeItem('paymates_access_token');
    window.localStorage.removeItem('paymates_refresh_token');
    clearNavigationSnapshot();
    setAgent(undefined);
    closeVoiceAgent();
    setScreen('auth');
    notify('Đã đăng xuất khỏi phiên làm việc.');
  };

  const openAgentResult = async ({ activityId, invoiceId }: { activityId: string; invoiceId?: string }) => {
    const [detail, summary] = await Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]);
    const updated = mapActivity(detail, summary);
    setActivities((current) => current.some(({ id }) => id === activityId)
      ? current.map((activity) => activity.id === activityId ? updated : activity) : [updated, ...current]);
    setSelectedActivityId(activityId);
    if (invoiceId) setSelectedInvoiceId(invoiceId);
    setActivityTab('invoices');
    setScreen(invoiceId ? 'invoice-detail' : 'activity-detail');
    if (!invoiceId) void paymatesApi.people().then(({ items }) => setSavedIdentities(items.map(mapPerson))).catch(() => undefined);
    setAgent(undefined);
  };

  const refreshAgentActivity = (activityId: string) => {
    void Promise.all([paymatesApi.activity(activityId), paymatesApi.summary(activityId)]).then(([detail, summary]) => {
      const updated = mapActivity(detail, summary);
      setActivities((current) => current.some((item) => item.id === activityId)
        ? current.map((item) => item.id === activityId ? updated : item)
        : [updated, ...current]);
    }).catch(() => undefined);
  };

  const returnToAssistant = () => {
    setAdvancedVoiceAgent(false);
    setVoiceCreateOpen(false);
    setVoiceWorkflowOpen(false);
    setVoiceWorkflowDraft(null);
    setAiInvoiceDraft(null);
  };

  const syncCreatedActivity = (created: ApiActivity) => {
    const placeholder = mapActivity({ ...created, invoices: [], totalCost: 0 });
    setActivities((current) => current.some(({ id }) => id === created.id) ? current : [placeholder, ...current]);
    refreshAgentActivity(created.id);
    void paymatesApi.people().then(({ items }) => setSavedIdentities(items.map(mapPerson))).catch(() => undefined);
  };

  const handleAgentAction = async ({ action, payload, requestId }: { action: string; payload: Record<string, unknown>; requestId?: string }) => {
    const normalizedAction = action.trim().toLowerCase().replace(/[-\s]+/g, '_');
    if (normalizedAction === 'create_activity') {
      applyVoiceActivityDraftPatch({ phase: 'submitting', error: undefined });
      const title = String(payload.title || '').trim();
      if (!title) throw new Error('Thiếu tên hoạt động để tạo mới.');
      const people = [{ id: actorId, name: userName }, ...savedIdentities.filter(({ id }) => id !== actorId)];
      const personIds = new Set<string>();
      const newMemberNames: string[] = [];
      for (const name of Array.isArray(payload.memberNames) ? payload.memberNames : []) {
        if (typeof name !== 'string' || !name.trim()) continue;
        const matches = matchPeople(name, people, actorId);
        if (matches.length > 1) throw new Error(`Có nhiều người tên ${name}. Hãy nói tên đầy đủ.`);
        if (matches.length) personIds.add(matches[0].id);
        else newMemberNames.push(name);
      }
      await paymatesApi.createActivity({
        title,
        description: typeof payload.description === 'string' ? payload.description : '',
        startsAt: typeof payload.startsAt === 'string' ? payload.startsAt : undefined,
        personIds: [...personIds],
        newMemberNames,
        clientRequestId: requestId ?? crypto.randomUUID(),
      });
      applyVoiceActivityDraftPatch({ phase: 'success', error: undefined });
      setVoiceCreateOpen(false);
      setVoiceActivityDraft({ ...EMPTY_ACTIVITY_VOICE_DRAFT });
    } else if (normalizedAction === 'update_activity') {
      const activityId = String(payload.activityId || selectedActivityId || '');
      if (!activityId) throw new Error('Chưa xác định được hoạt động cần cập nhật.');
      const update = { ...payload };
      delete update.activityId;
      await paymatesApi.updateActivity(activityId, update);
    } else if (['create_invoice', 'add_invoice', 'add_receipt', 'create_receipt'].includes(normalizedAction)) {
      const activityId = String(payload.activityId || selectedActivityId || '');
      if (!activityId) throw new Error('Chưa xác định được hoạt động để thêm hóa đơn.');
      await paymatesApi.createReceipt(activityId, payload);
    } else if (['split_invoice', 'split_receipt', 'apply_split'].includes(normalizedAction)) {
      const invoiceId = String(payload.invoiceId || '');
      if (!invoiceId) throw new Error('Chưa xác định được hóa đơn cần chia.');
      const invoice = activities.flatMap((activity) => activity.invoices || []).find((item) => item.id === invoiceId);
      const allocations = Array.isArray(payload.allocations) ? payload.allocations : [];
      if (!invoice || allocations.length === 0) throw new Error('Thiếu dữ liệu phân bổ món trong hóa đơn.');
      const items = invoice.items.map((item) => {
        const allocation = allocations.find((entry: any) => entry?.itemId === item.id);
        return { name: item.name, amount: item.amount, participantIds: Array.isArray(allocation?.participantIds) ? allocation.participantIds : item.participantIds };
      });
      await paymatesApi.updateReceipt(invoiceId, { participantIds: Array.from(new Set(items.flatMap((item) => item.participantIds))), items });
    } else if (['update_invoice', 'update_receipt', 'resolve_clarification'].includes(normalizedAction)) {
      const invoiceId = String(payload.invoiceId || '');
      if (!invoiceId) throw new Error('Chưa xác định được hóa đơn cần cập nhật.');
      await paymatesApi.updateReceipt(invoiceId, payload);
    } else if (['mark_paid', 'settle', 'settlement', 'confirm_payment'].includes(normalizedAction)) {
      const activityId = String(payload.activityId || selectedActivityId || '');
      const memberId = String(payload.memberId || payload.debtorId || '');
      if (!activityId || !memberId) throw new Error('Thiếu activityId hoặc memberId để quyết toán.');
      await paymatesApi.markMemberPaid(activityId, memberId);
    } else if (['send_reminder', 'send_payment_reminder', 'remind_payment'].includes(normalizedAction)) {
      const activityId = String(payload.activityId || selectedActivityId || '');
      const memberId = String(payload.memberId || payload.debtorId || '');
      if (!activityId || !memberId) throw new Error('Thiếu activityId hoặc memberId để gửi nhắc thanh toán.');
      await paymatesApi.sendZaloReminder({ activityId, memberId, text: String(payload.text || 'Bạn vui lòng hoàn tất thanh toán trên PayMates nhé.') });
    } else {
      throw new Error(`AI chưa được cấp quyền thực hiện thao tác: ${action}.`);
    }
    await loadWorkspace().catch(() => notify('Đã lưu. Tải lại trang để cập nhật dữ liệu.', 'info'));
    setVoiceWorkflowOpen(false);
    setVoiceWorkflowDraft(null);
    notify('Đã thực hiện thao tác sau khi bạn xác nhận.', 'check_circle', 'success');
    return { ok: true };
  };

  const applyVoiceActivityDraftPatch = (patch: ActivityVoiceDraftPatch) => {
    setVoiceActivityDraft((current) => {
      const next = patch.reset ? { ...EMPTY_ACTIVITY_VOICE_DRAFT } : { ...current };
      if (patch.title !== undefined) next.title = patch.title || '';
      if (patch.description !== undefined) next.description = patch.description || '';
      if (patch.startsAt !== undefined) next.startsAt = patch.startsAt;
      if (patch.members !== undefined) next.members = patch.members;
      if (patch.receipts !== undefined) next.receipts = patch.receipts;
      if (patch.transcript !== undefined) next.transcript = patch.transcript;
      if (patch.phase !== undefined) next.phase = patch.phase;
      if (patch.error !== undefined) next.error = patch.error;
      next.missing = patch.missing || [
        !next.title ? 'Tên hoạt động' : '',
        next.members.length === 0 ? 'Thành viên' : '',
      ].filter(Boolean);
      return next;
    });
  };

  const applyVoiceWorkflowDraftPatch = (patch: ActivityVoiceWorkflowDraftPatch) => {
    setVoiceWorkflowDraft((current) => {
      if (!current) return current;
      return {
        ...current,
        ...patch,
        surface: patch.surface || current.surface,
        fields: patch.fields || current.fields,
        missing: patch.missing || current.missing,
        phase: patch.phase || current.phase,
      };
    });
  };

  const handleVoiceActivityClose = () => {
    closeVoiceAgent();
    setVoiceActivityDraft({ ...EMPTY_ACTIVITY_VOICE_DRAFT });
  };

  const handleVoiceWorkflowClose = () => {
    setVoiceWorkflowOpen(false);
    setVoiceWorkflowDraft(null);
  };

  const handleAgentOpenSurface = (surface: string, activityId?: string | null, invoiceId?: string | null) => {
    if (activityId) setSelectedActivityId(activityId);
    if (invoiceId) setSelectedInvoiceId(invoiceId);
    if (surface === 'create_activity') { setScreen('overview'); setAiCreateOpen(false); setVoiceWorkflowOpen(false); setVoiceWorkflowDraft(null); setVoiceActivityDraft({ ...EMPTY_ACTIVITY_VOICE_DRAFT }); setVoiceCreateOpen(true); return; }
    if (surface !== 'groups' && surface !== 'create_activity') {
      const labels: Record<string, string> = { update_activity: 'Cập nhật hoạt động', add_invoice: 'Thêm hóa đơn', update_invoice: 'Cập nhật hóa đơn', split_invoice: 'Chia hóa đơn', resolve_clarification: 'Làm rõ phân bổ', settlement: 'Quyết toán', send_reminder: 'Nhắc thanh toán' };
      setVoiceWorkflowDraft({ surface: surface as ActivityVoiceWorkflowDraft['surface'], title: labels[surface] || 'PayMates AI', fields: [], missing: [], transcript: '', phase: 'collecting' });
      setVoiceWorkflowOpen(true);
    }
    if (surface === 'add_invoice') { setAiInvoiceDraft(null); if (activityId) setOcrTargetActivityId(activityId); setScreen('activity-detail'); setOcrOpen(true); return; }
    if (surface === 'groups') { setScreen('groups'); return; }
    if (surface === 'settlement') setScreen('activity-detail');
    if (surface === 'update_invoice') setScreen('invoice-detail');
  };

  return (
    <>
      {voiceAgentRequest > 0 && screen !== 'auth' && screen !== 'public-view' && !isRestoringSession && (
        <AssistantDock actorId={actorId} entryIntent={voiceEntryIntent} suspended={advancedVoiceAgent}
          visibleActivityId={screen === 'activity-detail' || screen === 'invoice-detail' ? currentActivity?.id : undefined}
          visibleActivityTitle={screen === 'activity-detail' || screen === 'invoice-detail' ? currentActivity?.title : undefined}
          onClose={closeVoiceAgent} onOpenActivity={(activityId) => openAgentResult({ activityId })}
          onCreated={syncCreatedActivity} onActivityChanged={refreshAgentActivity} onAdvanced={() => setAdvancedVoiceAgent(true)} />
      )}
      {voiceAgentRequest > 0 && advancedVoiceAgent && screen !== 'auth' && screen !== 'public-view' && !isRestoringSession && <AiAgentDock openRequest={voiceAgentRequest} onClose={returnToAssistant} onUseText={() => {
        closeVoiceAgent();
        openAgent(screen === 'activity-detail' || screen === 'invoice-detail' ? currentActivity?.id : undefined);
      }} context={{ entryIntent: voiceEntryIntent, screen, activities, groups: savedGroups, identities: savedIdentities, selectedActivityId, selectedInvoiceId, invoiceDraft: aiInvoiceDraft }} userName={userName} onOpenSurface={handleAgentOpenSurface} onExecuteAction={handleAgentAction} onActivityDraftPatch={applyVoiceActivityDraftPatch} onActivityDraftTranscript={(transcript) => voiceCreateOpen ? applyVoiceActivityDraftPatch({ transcript }) : applyVoiceWorkflowDraftPatch({ transcript })} onWorkflowDraftPatch={applyVoiceWorkflowDraftPatch} />}
      {screen === 'auth' && (
        <AuthScreen
          onLoginSuccess={async (name, credentials) => {
            try {
              if (!credentials) throw new Error('Thiếu thông tin đăng nhập.');
              const session = credentials.register
                ? await paymatesApi.register({ ...credentials, displayName: name, acceptedTerms: true })
                : await paymatesApi.login(credentials);
               window.localStorage.setItem('paymates_access_token', session.accessToken);
               window.localStorage.setItem('paymates_refresh_token', session.refreshToken);
              setUserName(session.person.name || name);
              await loadWorkspace();
              setScreen('overview');
            } catch (error) {
              notify(error instanceof Error ? error.message : 'Đăng nhập thất bại.', 'error', 'error');
            }
          }}
          onNotify={notify}
        />
      )}

      {screen === 'overview' && voiceCreateOpen && <AiVoiceCreateActivityScreen draft={voiceActivityDraft} onClose={handleVoiceActivityClose} />}
      {voiceWorkflowOpen && voiceWorkflowDraft && <AiVoiceWorkflowScreen draft={voiceWorkflowDraft} onClose={handleVoiceWorkflowClose} />}

      {screen === 'overview' && !voiceCreateOpen && (
        <OverviewScreen
          userName={userName}
          activities={activities}
          onNavigate={setScreen}
          onLogout={handleLogout}
          onOpenAgent={() => openVoiceAgent('assistant')}
          onOpenActivityDetail={handleOpenActivityDetail}
          onOpenAiCreate={() => openVoiceAgent('create_activity')}
          onOpenVietQr={(amountText, payerText, memo) =>
            setVietQr({ isOpen: true, amountText, payerText, memo })
          }
          onNotify={notify}
        />
      )}

      {screen === 'activity-detail' && currentActivity && (
        <ActivityDetailScreen
          userName={userName}
          activity={currentActivity}
          onNavigate={setScreen}
          onLogout={handleLogout}
          onOpenAgent={() => openVoiceAgent('assistant')}
          onOpenInvoiceDetail={handleOpenInvoiceDetail}
          onOpenAddInvoice={() => openAgent(currentActivity.id)}
          onOpenPublicView={() => handleOpenPublicView(currentActivity.id)}
          onOpenVietQr={(amountText, payerText, memo) =>
            setVietQr({ isOpen: true, amountText, payerText, memo })
          }
          onMarkMemberPaid={handleMarkMemberPaid}
          onSavePaymentAccount={async (account) => {
            await paymatesApi.updateActivity(currentActivity.id, account);
            setActivities((previous) => previous.map((item) => item.id === currentActivity.id ? { ...item, ...account } : item));
            notify('Đã lưu tài khoản nhận chuyển khoản.', 'check_circle', 'success');
          }}
          onResolveClarification={handleResolveClarification}
          onUpdateActivityTitle={async (actId, title) => {
            try {
              await paymatesApi.updateActivity(actId, { title });
              setActivities((prev) => prev.map((a) => (a.id === actId ? { ...a, title } : a)));
            } catch (error) {
              notify(error instanceof Error ? error.message : 'Không cập nhật được tên hoạt động.', 'error', 'error');
            }
          }}
          initialActiveTab={activityTab}
          onActiveTabChange={setActivityTab}
          onNotify={notify}
        />
      )}

      {screen === 'invoice-detail' && currentActivity && currentInvoice && (
        <InvoiceDetailScreen
          userName={userName}
          activity={currentActivity}
          invoice={currentInvoice}
          onNavigate={setScreen}
          onLogout={handleLogout}
          onOpenAgent={() => openVoiceAgent('assistant')}
          onToggleItemParticipant={handleToggleItemParticipant}
          onNotify={notify}
        />
      )}

      {screen === 'groups' && (
        <GroupsScreen
          userName={userName}
          groups={savedGroups}
          identities={savedIdentities}
          onNavigate={setScreen}
          onLogout={handleLogout}
          onOpenAgent={() => openVoiceAgent('assistant')}
          onAddGroup={async (grp) => {
            try {
              const created = await paymatesApi.createGroup({ name: grp.name, description: grp.description, emoji: grp.emoji, memberNames: grp.memberNames });
              setSavedGroups((prev) => [mapGroup(created), ...prev]);
            } catch (error) {
              notify(error instanceof Error ? error.message : 'Không tạo được nhóm.', 'error', 'error');
            }
          }}
          onUpdateGroup={async (grp) => {
            try {
              const updated = await paymatesApi.updateGroup(grp.id, { name: grp.name, description: grp.description, emoji: grp.emoji });
              setSavedGroups((prev) => prev.map((g) => (g.id === grp.id ? mapGroup(updated) : g)));
            } catch (error) { notify(error instanceof Error ? error.message : 'Không cập nhật được nhóm.', 'error', 'error'); }
          }}
          onAddIdentity={async (identity) => {
            try {
              const created = await paymatesApi.createPerson({ displayName: identity.name, phone: identity.phone, bank: identity.bank, accountNumber: identity.accountNumber, accountHolder: identity.accountHolder });
              setSavedIdentities((prev) => [mapPerson(created), ...prev]);
            } catch (error) {
              notify(error instanceof Error ? error.message : 'Không tạo được danh tính.', 'error', 'error');
            }
          }}
          onUpdateIdentity={async (id) => {
            try {
              const updated = await paymatesApi.updatePerson(id.id, { displayName: id.name, phone: id.phone, bank: id.bank, accountNumber: id.accountNumber, accountHolder: id.accountHolder });
              setSavedIdentities((prev) => prev.map((item) => (item.id === id.id ? mapPerson(updated) : item)));
            } catch (error) { notify(error instanceof Error ? error.message : 'Không cập nhật được danh tính.', 'error', 'error'); }
          }}
          onOpenOcrModalFromGroup={handleOpenOcrFromGroup}
          initialActiveTab={groupsTab}
          onActiveTabChange={setGroupsTab}
          onNotify={notify}
        />
      )}

      {screen === 'public-view' && currentActivity && (
        <PublicViewScreen
          activity={currentActivity}
          onNavigate={(nextScreen) => {
            if (publicActivityId && nextScreen === 'activity-detail') {
              window.location.assign(`/app/activities/${encodeURIComponent(currentActivity.id)}`);
              return;
            }
            setScreen(nextScreen);
          }}
          onNotify={notify}
        />
      )}

      {agent && actorId && screen !== 'auth' && screen !== 'public-view' && (
        <AgentPanel
          key={agent.activityId ?? agent.intent}
          intent={agent.intent}
          activity={agentActivity}
          actor={{ id: actorId, name: userName }}
          people={agentActivity ? agentActivity.members.filter(({ active }) => active !== false)
            : [{ id: actorId, name: userName }, ...savedIdentities.filter(({ id }) => id !== actorId)]}
          minimized={agent.minimized}
          onMinimize={() => setAgent((current) => current && { ...current, minimized: true })}
          onClose={() => setAgent(undefined)}
          onOpenResult={openAgentResult}
          onDetailedForm={(prompt, file) => {
            setAgent(undefined);
            if (agentActivity) {
              setOcrTargetActivityId(agentActivity.id);
              setOcrInitialFile(file ?? null);
              setOcrInitialText(prompt);
              setOcrOpen(true);
            } else {
              setAiCreatePrompt(prompt);
              setAiCreateOpen(true);
            }
          }}
        />
      )}

      {/* Global AI Create Activity Modal */}
      <AiCreateActivityModal
        isOpen={aiCreateOpen}
        onClose={() => setAiCreateOpen(false)}
        initialPrompt={aiCreatePrompt}
        userName={userName}
        savedGroups={savedGroups}
        savedIdentities={savedIdentities}
        onCreateActivity={handleCreateActivity}
        onCreateGroupClick={() => setScreen('groups')}
        onOpenOcrWithImage={currentActivity ? (file) => {
          setOcrTargetActivityId(currentActivity.id);
          setOcrInitialFile(file);
          setOcrOpen(true);
        } : undefined}
        onNotify={notify}
      />

      {/* Global OCR Add Invoice Modal */}
      {targetActivity && <OcrAddInvoiceModal
        isOpen={ocrOpen}
        onClose={() => {
          setOcrOpen(false);
          setOcrInitialFile(null);
          setAiInvoiceDraft(null);
          setOcrInitialText('');
        }}
        initialText={ocrInitialText}
        members={targetActivity.members}
        initialFile={ocrInitialFile}
        nextCodeNumber={targetActivity.invoices.length + 1}
        onSaveInvoice={handleSaveInvoice}
        onNotify={notify}
        onDraftReady={(draft) => {
          setAiInvoiceDraft({ ...draft, activityId: ocrTargetActivityId, version: Date.now() });
          applyVoiceWorkflowDraftPatch({
            fields: [
              { label: 'Tên hóa đơn', value: draft.title },
              { label: 'Cửa hàng', value: draft.merchantName || 'Chưa có' },
              { label: 'Tổng tiền', value: `${draft.amount.toLocaleString('vi-VN')} ₫` },
              { label: 'Số món', value: String(draft.items.length) },
            ],
            missing: [],
            phase: 'processing',
          });
        }}
      />}

      {/* Global VietQR Modal */}
      {currentActivity && <VietQrModal
        isOpen={vietQr.isOpen}
        onClose={() => setVietQr((prev) => ({ ...prev, isOpen: false }))}
        amountText={vietQr.amountText}
        payerText={vietQr.payerText}
        bankName={currentActivity.bankName}
        accountNumber={currentActivity.bankAccount}
        accountHolder={currentActivity.bankHolder}
        memo={vietQr.memo || 'PAYMATES DALAT'}
        onNotify={(msg, icon) => notify(msg, icon, 'success')}
      />}

      {/* Global Toast Notification */}
      {toast && (
        <div
          id="system-toast"
          className={`fixed bottom-6 right-6 z-[90] flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-2xl text-sm max-w-md transition-all ${
            toast.variant === 'error'
              ? 'bg-[#ba1a1a] text-white'
              : 'bg-[#0F172A] text-white'
          }`}
        >
          <span
            className={`material-symbols-outlined text-[20px] shrink-0 ${
              toast.variant === 'error' ? 'text-white' : 'text-[#a9f0df]'
            }`}
          >
            {toast.icon || 'check_circle'}
          </span>
          <span>{toast.message}</span>
        </div>
      )}
    </>
  );
}
