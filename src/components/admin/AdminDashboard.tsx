import React, { useState, useEffect, useRef } from 'react';
import { api } from '../../api/client.ts';
import { YtEcosystemApp } from '../../yt-ecosystem/YtEcosystemApp.tsx';
import { useAuth } from '../../context/AuthContext.tsx';
import type { TaskItem, TaskSubmission, WithdrawalRequest, PlatformSettings, CampaignItem, TaskBuilderMeta, TreasurySummary } from '../../types/index.ts';
import { OwnerOverviewMetrics } from './finance/OwnerOverviewMetrics.tsx';
import { TreasuryControlView } from './finance/TreasuryControlView.tsx';
import { LedgerAuditView } from './finance/LedgerAuditView.tsx';
import { FinancialReportsView } from './finance/FinancialReportsView.tsx';
import { TaxManagementView } from './finance/TaxManagementView.tsx';
import { ExternalAccountsView } from './finance/ExternalAccountsView.tsx';
import { DatabaseErrorsView } from './DatabaseErrorsView.tsx';
import { GeoManagementView } from './GeoManagementView.tsx';
import { AdminSurveysAndAssetsView } from './AdminSurveysAndAssetsView.tsx';
import { AdManagementHub } from './AdManagementHub.tsx';
import { GeoLocationSelector, type GeoMultiValue } from '../common/GeoLocationSelector.tsx';
import { TaskBuilderFields, TaskCardLivePreview } from '../tasks/TaskBuilderFields.tsx';
import { assertNoSensitiveSignupFields, getDefaultTaskImageUrl, getTaskKindLabel, inferTaskKindFromCategory, mapTaskKindToCategory, normalizeProofRequirements } from '../../../shared/taskMeta.ts';
import { fetchGeoCountries } from '../../services/geoService.ts';
import type { CountryItem } from '../../types/index.ts';
import {
  ShieldAlert,
  CheckCircle,
  Banknote,
  PlusCircle,
  Download,
  Eye,
  RefreshCw,
  Lock,
  Unlock,
  X,
  Trash2,
  Megaphone,
  Play,
  RotateCcw,
  FileText,
  Pencil,
  Crown,
  Send,
  TrendingUp,
  Landmark,
  WalletCards,
  BookOpenCheck,
  PieChart,
  ReceiptText,
  Coins,
  ClipboardCheck,
  BanknoteArrowUp,
  ListTodo,
  LayoutGrid,
  Rocket,
  Users,
  AlertTriangle,
  Settings,
  ChevronLeft,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { SecureImageView } from '../common/SecureImageView.tsx';
import {
  CampaignDetailsModal,
  CampaignInvoiceModal,
  getCampaignStatusLabel,
} from '../advertiser/CampaignModals.tsx';
import { addMoney, formatYer, mulMoney, roundYer6 } from '../../../shared/money.ts';

export const AdminDashboard: React.FC = () => {
  const { user, isAdmin, showToast, openConfirmModal } = useAuth();
  const [activeTab, setActiveTab] = useState<'overview' | 'treasury' | 'external_accounts' | 'ledger' | 'reports' | 'taxes' | 'geo' | 'ad_center' | 'taska_coin' | 'surveys_assets' | 'db_errors' | 'submissions' | 'withdrawals' | 'tasks' | 'campaigns' | 'users' | 'settings'>('overview');
  
  // Platform YER finance state (separate from TASKA mining)
  const [stats, setStats] = useState<any>(null);
  const [treasury, setTreasury] = useState<TreasurySummary | null>(null);

  // Data state
  const [submissions, setSubmissions] = useState<TaskSubmission[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignItem[]>([]);
  const [usersList, setUsersList] = useState<any[]>([]);
  const [activeTodayCount, setActiveTodayCount] = useState(0);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Action modals
  const [reviewingSubmission, setReviewingSubmission] = useState<TaskSubmission | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [payingWithdrawal, setPayingWithdrawal] = useState<WithdrawalRequest | null>(null);
  const [transferRef, setTransferRef] = useState('');
  const [withdrawingRejectReason, setWithdrawingRejectReason] = useState('');
  
  // New Task form
  const isCreatingTaskRef = useRef(false);
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [isSubmittingTask, setIsSubmittingTask] = useState(false);
  const [creationKey, setCreationKey] = useState<string>(() => crypto.randomUUID());
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskCat, setNewTaskCat] = useState('app_testing');
  const [newTaskReward, setNewTaskReward] = useState('10');
  const [newTaskQty, setNewTaskQty] = useState('50');
  const [newTaskTime, setNewTaskTime] = useState('10');
  const [newTaskDurationDays, setNewTaskDurationDays] = useState('7');
  const [newTaskGeo, setNewTaskGeo] = useState<GeoMultiValue>({
    countryId: '',
    isNationwide: true,
    targetDivisionIds: [],
    targetDivisions: [],
  });
  const [newTaskMeta, setNewTaskMeta] = useState<TaskBuilderMeta>({
    taskKind: 'app_testing',
    isFeatured: false,
    fields: {},
  });

  // Edit Existing Task modal (non-financial metadata only)
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskDesc, setEditTaskDesc] = useState('');
  const [editTaskCat, setEditTaskCat] = useState('app_testing');
  const [editTaskTime, setEditTaskTime] = useState('10');
  const [editTaskStatus, setEditTaskStatus] = useState<TaskItem['status']>('ACTIVE');
  const [editTaskMeta, setEditTaskMeta] = useState<TaskBuilderMeta>({
    taskKind: 'app_testing',
    isFeatured: false,
    fields: {},
  });
  const [isSavingTaskEdit, setIsSavingTaskEdit] = useState(false);

  // Admin Broadcast Notification form
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [isBroadcasting, setIsBroadcasting] = useState(false);

  const [adminCountries, setAdminCountries] = useState<CountryItem[]>([]);
  const [userCountryFilter, setUserCountryFilter] = useState<string>('');

  // Adjust User Balance modal
  const [adjustingUser, setAdjustingUser] = useState<any | null>(null);
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustReason, setAdjustReason] = useState('');

  // Proof Image Preview & Campaign Modals
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [selectedAdminCampaign, setSelectedAdminCampaign] = useState<CampaignItem | null>(null);
  const [invoiceAdminCampaign, setInvoiceAdminCampaign] = useState<CampaignItem | null>(null);

  const loadAllAdminData = async () => {
    setIsLoading(true);
    try {
      const [overviewRes, subsRes, withsRes, tasksRes, campsRes, usersRes, setRes, treasuryRes] = await Promise.all([
        api.getAdminOverview().catch(() => ({ stats: null })),
        api.getAdminSubmissions().catch(() => ({ submissions: [] })),
        api.getAdminWithdrawals().catch(() => ({ withdrawals: [] })),
        api.getAdminTasks().catch(() => ({ tasks: [] })),
        api.getAdminCampaigns().catch(() => ({ campaigns: [] })),
        api.getAdminUsers().catch(() => ({ users: [] })),
        api.getSettings().catch(() => ({ settings: null })),
        api.getTreasury().catch(() => ({ treasury: null })),
      ]);
      if (overviewRes?.stats) setStats(overviewRes.stats);
      if (subsRes?.submissions) setSubmissions(subsRes.submissions);
      if (withsRes?.withdrawals) setWithdrawals(withsRes.withdrawals);
      if (tasksRes?.tasks) setTasks(tasksRes.tasks);
      if (campsRes?.campaigns) setCampaigns(campsRes.campaigns);
      if (usersRes?.users) setUsersList(usersRes.users);
      if (Number.isFinite(Number(usersRes?.activeTodayCount))) setActiveTodayCount(Number(usersRes.activeTodayCount));
      if (setRes?.settings) setSettings(setRes.settings);
      if (treasuryRes?.treasury) setTreasury(treasuryRes.treasury);
    } catch (err) {
      console.error('Failed to load admin data', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAllAdminData();
    fetchGeoCountries(true)
      .then(({ countries }) => setAdminCountries(countries))
      .catch(() => {});
  }, []);

  // --- SUBMISSION ACTIONS ---
  const handleApproveSubmission = (sub: TaskSubmission) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تنفيذ هذا الإجراء.', 'error');
      return;
    }
    openConfirmModal({
      title: 'اعتماد إثبات المهمة وصرف المكافأة',
      message: `هل تريد اعتماد إثبات "${sub.taskTitle}" وإيداع ${formatYer(sub.taskRewardYer ?? 0)} ر.ي في محفظة ${sub.userFullName}؟`,
      confirmLabel: 'تأكيد الاعتماد',
      cancelLabel: 'إلغاء',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await api.reviewSubmission(sub.id, 'APPROVE');
          try {
            confetti({ particleCount: 50, spread: 40 });
          } catch {}
          showToast(`تمت الموافقة على إثبات "${sub.taskTitle}" وإيداع المكافأة آلياً!`, 'success');
          setReviewingSubmission(null);
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل في اعتماد الإثبات', 'error');
        }
      },
    });
  };

  const handleRejectSubmission = (sub: TaskSubmission) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تنفيذ هذا الإجراء.', 'error');
      return;
    }
    if (!rejectReason.trim()) {
      showToast('يرجى كتابة سبب رفض الإثبات للتوضيح للمستخدم', 'error');
      return;
    }
    openConfirmModal({
      title: 'رفض إثبات المهمة',
      message: `هل أنت متأكد من رفض إثبات "${sub.taskTitle}" المقدم من ${sub.userFullName}؟`,
      confirmLabel: 'تأكيد الرفض',
      cancelLabel: 'إلغاء',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await api.reviewSubmission(sub.id, 'REJECT', rejectReason);
          showToast('تم رفض الإثبات وإشعار المستخدم بالسبب.', 'info');
          setReviewingSubmission(null);
          setRejectReason('');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل في رفض الإثبات', 'error');
        }
      },
    });
  };

  // --- WITHDRAWAL ACTIONS ---
  const handleConfirmPayout = (w: WithdrawalRequest) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تنفيذ هذا الإجراء.', 'error');
      return;
    }
    if (!transferRef.trim()) {
      showToast('يرجى إدخال رقم مرجع الحوالة البنكية أو إشعار الإرسال', 'error');
      return;
    }
    openConfirmModal({
      title: 'تأكيد إرسال الحوالة المالية',
      message: `هل تم تحويل مبلغ ${formatYer(w.netAmount)} ر.ي للمستفيد ${w.beneficiaryName} برقم مرجع ${transferRef.trim()}؟`,
      confirmLabel: 'تأكيد الصرف',
      cancelLabel: 'إلغاء',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await api.reviewWithdrawal(w.id, 'PAY', { transferReference: transferRef.trim() });
          showToast(`تم تأكيد إرسال الحوالة برقم ${transferRef.trim()}!`, 'success');
          setPayingWithdrawal(null);
          setTransferRef('');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل في تأكيد الحوالة', 'error');
        }
      },
    });
  };

  const handleRejectWithdrawal = (w: WithdrawalRequest) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تنفيذ هذا الإجراء.', 'error');
      return;
    }
    if (!withdrawingRejectReason.trim()) {
      showToast('يرجى ذكر سبب رفض طلب السحب واسترجاع الرصيد للمستخدم', 'error');
      return;
    }
    openConfirmModal({
      title: 'رفض السحب واسترجاع الرصيد',
      message: `هل تريد رفض طلب السحب بمبلغ ${formatYer(w.amount)} ر.ي وإعادة الرصيد لمحفظة ${w.beneficiaryName}؟`,
      confirmLabel: 'تأكيد الرفض',
      cancelLabel: 'إلغاء',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await api.reviewWithdrawal(w.id, 'REJECT', { reason: withdrawingRejectReason.trim() });
          showToast('تم رفض السحب وإرجاع الرصيد المحجوز إلى محفظة المستخدم فوراً.', 'info');
          setPayingWithdrawal(null);
          setWithdrawingRejectReason('');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل في رفض طلب السحب', 'error');
        }
      },
    });
  };

  // --- CREATE NEW TASK ---
  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تنفيذ هذا الإجراء.', 'error');
      return;
    }
    if (isCreatingTaskRef.current || isSubmittingTask) return;

    isCreatingTaskRef.current = true;
    setIsSubmittingTask(true);

    try {
      assertNoSensitiveSignupFields(newTaskMeta.taskKind, [
        newTaskTitle,
        newTaskDesc,
        newTaskMeta.fields?.signupRequirements,
        newTaskMeta.fields?.offerConditions,
        newTaskMeta.fields?.proofNotes,
        newTaskMeta.proofConfig?.proofPromptText,
        newTaskMeta.acceptanceCriteria,
      ]);

      const daysNum = Math.min(30, Math.max(1, Number(newTaskDurationDays) || 7));
      const deadline = new Date(Date.now() + daysNum * 24 * 60 * 60 * 1000).toISOString();
      const derivedSteps = (newTaskMeta.fields?.steps || newTaskMeta.fields?.questions || [])
        .map((s) => s.trim())
        .filter(Boolean);
      const normalizedProof = normalizeProofRequirements(newTaskMeta.proofConfig, newTaskMeta, newTaskMeta.taskKind);

      await api.createAdminTask({
        title: newTaskTitle,
        description: newTaskDesc,
        category: mapTaskKindToCategory(newTaskMeta.taskKind, newTaskCat),
        taskKind: newTaskMeta.taskKind,
        isFeatured: Boolean(newTaskMeta.isFeatured),
        taskMeta: newTaskMeta,
        steps: derivedSteps.length > 0 ? derivedSteps : undefined,
        rewardYer: Number(newTaskReward),
        totalQuantity: Number(newTaskQty),
        timeEstimateMinutes: Number(newTaskTime),
        deadline,
        proofRequirements: normalizedProof,
        creationKey,
        countryId: newTaskGeo.countryId || undefined,
        isNationwide: newTaskGeo.isNationwide,
        targetDivisionIds: newTaskGeo.isNationwide ? [] : newTaskGeo.targetDivisionIds,
      });
      showToast('تم نشر المهمة الجديدة بنجاح للمستخدمين!', 'success');
      setIsCreatingTask(false);
      setNewTaskTitle('');
      setNewTaskDesc('');
      setNewTaskMeta({ taskKind: 'app_testing', isFeatured: false, fields: {} });
      setCreationKey(crypto.randomUUID());
      await loadAllAdminData();
    } catch (err: any) {
      showToast(err.message || 'فشل في إنشاء المهمة', 'error');
    } finally {
      isCreatingTaskRef.current = false;
      setIsSubmittingTask(false);
    }
  };

  const openEditTaskModal = (task: TaskItem) => {
    setEditingTask(task);
    setEditTaskTitle(task.title);
    setEditTaskDesc(task.description);
    setEditTaskCat(task.category);
    setEditTaskTime(String(task.timeEstimateMinutes || 10));
    setEditTaskStatus(task.status);
    const hydratedProof = normalizeProofRequirements(task.proofRequirements, task.taskMeta, task.taskKind || inferTaskKindFromCategory(task.category));
    const { _taskMeta: _dropMeta, ...cleanProofConfig } = hydratedProof;
    setEditTaskMeta({
      ...(task.taskMeta || {}),
      taskKind: task.taskMeta?.taskKind || task.taskKind || inferTaskKindFromCategory(task.category),
      difficulty: task.taskMeta?.difficulty || task.difficulty || 'easy',
      isFeatured: Boolean(task.taskMeta?.isFeatured ?? task.isFeatured),
      proofConfig: cleanProofConfig,
      fields: {
        ...(task.taskMeta?.fields || {}),
        steps: task.taskMeta?.fields?.steps || (task.steps && task.steps.length > 0 ? task.steps : undefined),
      },
    });
  };

  const handleSaveTaskEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTask) return;
    setIsSavingTaskEdit(true);
    try {
      assertNoSensitiveSignupFields(editTaskMeta.taskKind, [
        editTaskTitle,
        editTaskDesc,
        editTaskMeta.fields?.signupRequirements,
        editTaskMeta.fields?.offerConditions,
        editTaskMeta.fields?.proofNotes,
        editTaskMeta.proofConfig?.proofPromptText,
        editTaskMeta.acceptanceCriteria,
      ]);

      const derivedSteps = (editTaskMeta.fields?.steps || editTaskMeta.fields?.questions || [])
        .map((s) => s.trim())
        .filter(Boolean);
      const normalizedProof = normalizeProofRequirements(editTaskMeta.proofConfig, editTaskMeta, editTaskMeta.taskKind);

      await api.updateAdminTask(editingTask.id, {
        title: editTaskTitle.trim(),
        description: editTaskDesc.trim(),
        category: mapTaskKindToCategory(editTaskMeta.taskKind, editTaskCat),
        taskKind: editTaskMeta.taskKind,
        isFeatured: Boolean(editTaskMeta.isFeatured),
        taskMeta: editTaskMeta,
        proofRequirements: normalizedProof,
        timeEstimateMinutes: Math.max(1, Number(editTaskTime) || 10),
        status: editTaskStatus,
        ...(derivedSteps.length > 0 ? { steps: derivedSteps } : {}),
      });
      showToast('تم حفظ تعديلات المهمة بنجاح.', 'success');
      setEditingTask(null);
      await loadAllAdminData();
    } catch (err: any) {
      showToast(err.message || 'فشل حفظ تعديلات المهمة.', 'error');
    } finally {
      setIsSavingTaskEdit(false);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastMessage.trim()) {
      showToast('يرجى إدخال عنوان ونص الإشعار.', 'error');
      return;
    }
    setIsBroadcasting(true);
    try {
      const res = await api.broadcastAdminNotification({
        title: broadcastTitle.trim(),
        message: broadcastMessage.trim(),
      });
      showToast(`تم إرسال الإشعار إلى ${res.sentCount} مستخدم بنجاح.`, 'success');
      setBroadcastTitle('');
      setBroadcastMessage('');
    } catch (err: any) {
      showToast(err.message || 'فشل إرسال الإشعار الجماعي.', 'error');
    } finally {
      setIsBroadcasting(false);
    }
  };

  // --- ADJUST BALANCE AUDITED ---
  const handleAdjustBalance = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تنفيذ هذا الإجراء.', 'error');
      return;
    }
    if (!adjustingUser || !adjustAmount || !adjustReason.trim()) {
      showToast('يرجى إدخال المبلغ وسبب التعديل الإداري.', 'error');
      return;
    }
    const numAdjust = roundYer6(Number(adjustAmount));
    if (!Number.isFinite(numAdjust) || numAdjust === 0) {
      showToast('يرجى إدخال قيمة تسوية صحيحة غير صفرية.', 'error');
      return;
    }
    openConfirmModal({
      title: 'تأكيد تسوية الرصيد المالي',
      message: `هل أنت متأكد من ${numAdjust > 0 ? 'إضافة' : 'خصم'} ${formatYer(Math.abs(numAdjust))} ر.ي لحساب ${adjustingUser.fullName}؟`,
      confirmLabel: 'تأكيد التسوية',
      cancelLabel: 'إلغاء',
      variant: numAdjust < 0 ? 'danger' : 'warning',
      onConfirm: async () => {
        try {
          await api.adjustUserBalance(adjustingUser.id, numAdjust, adjustReason.trim());
          showToast('تم تنفيذ التعديل المالي وتوثيقه في السجل المالي بنجاح.', 'success');
          setAdjustingUser(null);
          setAdjustAmount('');
          setAdjustReason('');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل في تعديل الرصيد', 'error');
        }
      },
    });
  };

  const handleDeleteTask = (task: TaskItem) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية حذف المهام.', 'error');
      return;
    }
    openConfirmModal({
      title: 'حذف المهمة',
      message: `هل أنت متأكد من حذف المهمة "${task.title}" نهائياً؟`,
      confirmLabel: 'تأكيد الحذف',
      cancelLabel: 'إلغاء',
      variant: 'danger',
      onConfirm: async () => {
        if (!user || user.role !== 'admin') {
          showToast('غير مصرح لك بتنفيذ هذا الإجراء.', 'error');
          return;
        }
        try {
          await api.deleteAdminTask(task.id);
          showToast('تم حذف المهمة بنجاح', 'success');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل حذف المهمة', 'error');
        }
      },
    });
  };

  // --- TOGGLE USER STATUS ---
  const handleToggleUserStatus = (targetUser: any) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية تعديل حالة الحسابات.', 'error');
      return;
    }
    const nextStatus = targetUser.status === 'active' ? 'suspended' : 'active';
    const isSuspending = nextStatus === 'suspended';
    openConfirmModal({
      title: isSuspending ? 'تجميد حساب المستخدم' : 'تفعيل / اعتماد الحساب',
      message: isSuspending
        ? `هل أنت متأكد من تجميد حساب "${targetUser.fullName}" ومنعه من الدخول؟`
        : `هل تريد تفعيل واعتماد حساب "${targetUser.fullName}"؟`,
      confirmLabel: isSuspending ? 'تأكيد التجميد' : 'تأكيد التفعيل والاعتماد',
      cancelLabel: 'إلغاء',
      variant: isSuspending ? 'danger' : 'primary',
      onConfirm: async () => {
        try {
          await api.updateUserStatus(targetUser.id, nextStatus);
          showToast(`تم ${isSuspending ? 'تجميد' : 'اعتماد وتفعيل'} الحساب بنجاح.`, 'info');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل في تحديث حالة المستخدم', 'error');
        }
      },
    });
  };

  const handleApproveCampaignAdmin = (camp: CampaignItem) => {
    if (!user || user.role !== 'admin') {
      showToast('ليس لديك صلاحية اعتماد الحملة الإعلانية.', 'error');
      return;
    }
    openConfirmModal({
      title: 'اعتماد مهمة المعلن',
      message: `هل تريد اعتماد حملة "${camp.title}"؟ ستنتقل إلى حالة بانتظار بدء التشغيل، ولن يتم تغيير أي رصيد أو تنفيذ تسوية مالية.`,
      confirmLabel: 'تأكيد الاعتماد',
      cancelLabel: 'إلغاء',
      variant: 'primary',
      onConfirm: async () => {
        try {
          const result = await api.approveAdminCampaign(camp.id);
          if (!result?.success) throw new Error('لم يؤكد النظام اعتماد الحملة.');
          showToast('تم اعتماد الحملة بنجاح. يمكن للمعلن الآن بدء تشغيلها.', 'success');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل اعتماد الحملة الإعلانية.', 'error');
        }
      },
    });
  };

  const handleStartCampaignAdmin = (camp: CampaignItem) => {
    openConfirmModal({
      title: 'تشغيل الحملة الإعلانية وإثبات الإيراد',
    message: `سيتم نشر مهام حملة "${camp.title}" وإثبات رسوم المنصة (${formatYer(camp.feeUnits)} ر.ي) في حساب إيرادات الإعلانات مرة واحدة فقط. هل تريد المتابعة؟`,
      confirmLabel: 'بدء الحملة',
      cancelLabel: 'إلغاء',
      variant: 'primary',
      onConfirm: async () => {
        try {
          await api.startAdminCampaign(camp.id);
          showToast('تم تشغيل الحملة وإثبات إيراد الرسوم بنجاح.', 'success');
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل بدء الحملة.', 'error');
        }
      },
    });
  };

  const handleSettleCampaignAdmin = (camp: CampaignItem, targetStatus: 'cancelled' | 'completed' = 'cancelled') => {
    const isComplete = targetStatus === 'completed';
    const refundEstimate = addMoney(
      camp.budgetEscrowBalance ?? 0,
      !camp.startedAt ? (camp.feeEscrowBalance ?? 0) : 0
    );
    openConfirmModal({
      title: isComplete ? 'إنهاء وإكمال الحملة الإعلانية' : 'إلغاء وتسوية الحملة الإعلانية',
      message: isComplete
        ? `سيتم إغلاق حملة "${camp.title}" بحالة (مكتملة)، وإبقاء رسوم المنصة المستحقة (${formatYer(camp.feeUnits)} ر.ي)، وإرجاع أي فائض متبقٍ من ميزانية المكافآت (${formatYer(refundEstimate)} ر.ي) لمحفظة المعلن "${camp.advertiserName}".`
        : !camp.startedAt
          ? `الحملة "${camp.title}" لم تبدأ بعد — سيتم إلغاؤها وإرجاع كامل المبلغ المحجوز (${formatYer(refundEstimate)} ر.ي شامل الميزانية والرسوم) لمحفظة المعلن "${camp.advertiserName}".`
          : `الحملة "${camp.title}" بدأت بالفعل — سيتم إلغاؤها والاحتفاظ برسوم المنصة (${formatYer(camp.feeUnits)} ر.ي) وإرجاع غير المستخدم من ميزانية المكافآت (${formatYer(camp.budgetEscrowBalance ?? 0)} ر.ي) لمحفظة المعلن.`,
      confirmLabel: isComplete ? 'تأكيد الإكمال والتسوية' : 'تأكيد الإلغاء والتسوية',
      cancelLabel: 'تراجع',
      variant: isComplete ? 'primary' : 'danger',
      onConfirm: async () => {
        try {
          const res = await api.settleAdminCampaign(camp.id, { targetStatus });
          showToast(
            `تم ${isComplete ? 'إكمال' : 'إلغاء'} الحملة وإرجاع ${formatYer(Number(res?.refundedUnits || 0))} ر.ي لمحفظة المعلن.`,
            'success'
          );
          await loadAllAdminData();
        } catch (err: any) {
          showToast(err.message || 'فشل تسوية الحملة.', 'error');
        }
      },
    });
  };

  const pendingSubmissionsCount = submissions.filter((s) => s.status === 'PENDING').length;
  const pendingWithdrawalsCount = withdrawals.filter((w) => w.status === 'PENDING').length;

  if (!user || user.role !== 'admin') {
    return (
      <div className="py-20 text-center max-w-md mx-auto">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 flex items-center justify-center mx-auto mb-4 border border-rose-200 dark:border-rose-900 shadow-sm">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">
          وصول محظور — لوحة خاصة بمالك المنصة فقط
        </h2>
        <p className="text-xs text-slate-500 leading-relaxed mb-3">
          هذه الواجهة الإدارية والمالية محصورة بحساب المالك المعتمد:
        </p>
        <div className="inline-block px-3 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-lg font-mono text-xs mb-6 border border-slate-200 dark:border-slate-700" dir="ltr">
          khalidalbuhiri@gmail.com
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Admin Header */}
      <div className="relative p-6 rounded-2xl bg-slate-900 text-white shadow-xl overflow-hidden border border-slate-800">
        <div className="absolute inset-0 opacity-20 pointer-events-none">
          <img
            src="/src/assets/images/admin_analytics_console_1793978998457.jpg"
            alt="شاشة التحليلات"
            className="w-full h-full object-cover"
          />
        </div>
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-emerald-400 mb-1">
              <span className="flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" />
                <span>لوحة إدارة المنصة (ADMIN)</span>
              </span>
              <span className="text-slate-500">·</span>
              <span className="px-2.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono text-[11px]" dir="ltr">
                khalidalbuhiri@gmail.com
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">
              إدارة منصة Yemen Task
            </h1>
            <p className="text-xs text-slate-300 mt-1">
              إدارة المهام والمستخدمين والإعلانات والإعدادات من لوحة واحدة.
            </p>
          </div>

          <button
            type="button"
            onClick={loadAllAdminData}
            title="تحديث البيانات"
            className="px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث البيانات</span>
          </button>
        </div>
      </div>

      {/* Admin Navigation Tabs — Compact 2-Row Horizontally Scrollable RTL Menu */}
      <div className="relative rounded-2xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 pt-2.5 overflow-hidden">
        <nav
          aria-label="أقسام لوحة الإدارة"
          dir="rtl"
          className="grid grid-rows-2 grid-flow-col auto-cols-[155px] gap-2.5 overflow-x-auto pb-2 px-4 snap-x snap-mandatory [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
        >
          {[
            { id: 'overview', label: 'المؤشرات المالية', count: null, icon: TrendingUp },
            { id: 'treasury', label: 'الخزينة والعمليات المالية', count: null, icon: Landmark },
            { id: 'external_accounts', label: 'الحسابات الخارجية وإيداعات المعلنين', count: null, icon: WalletCards },
            { id: 'ledger', label: 'دفتر الأستاذ والتدقيق', count: null, icon: BookOpenCheck },
            { id: 'reports', label: 'التقارير والإيرادات', count: null, icon: PieChart },
            { id: 'taxes', label: 'إدارة الضرائب', count: null, icon: ReceiptText },
            { id: 'ad_center', label: 'مركز الإعلانات والقوالب', count: null, icon: Megaphone },
            { id: 'taska_coin', label: 'TASKA · نظام التعدين المستقل', count: null, icon: Coins },
            { id: 'submissions', label: 'مراجعة الإثباتات', count: pendingSubmissionsCount, icon: ClipboardCheck },
            { id: 'withdrawals', label: 'طلبات السحب', count: pendingWithdrawalsCount, icon: BanknoteArrowUp },
            { id: 'tasks', label: 'إدارة المهام', count: tasks.length, icon: ListTodo },
            { id: 'surveys_assets', label: 'الاستبيانات والصور والتصنيفات', count: null, icon: LayoutGrid },
            { id: 'campaigns', label: 'حملات المعلنين', count: campaigns.filter((c) => c.status === 'pending_approval' || c.status === 'pending_start' || c.status === 'active').length, icon: Rocket },
            { id: 'users', label: 'المستخدمين والمعلنين', count: usersList.filter((u) => u.status === 'pending').length || usersList.length, icon: Users },
            { id: 'db_errors', label: 'أخطاء قاعدة البيانات', count: null, icon: AlertTriangle },
            { id: 'settings', label: 'إعدادات المنصة', count: null, icon: Settings },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            const isUrgent = tab.id === 'submissions' || tab.id === 'withdrawals';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                aria-current={isActive ? 'page' : undefined}
                className={`group relative h-[54px] px-2.5 py-1.5 flex items-center gap-2 snap-start shrink-0 rounded-xl border transition-all duration-200 text-right ${
                  isActive
                    ? 'bg-gradient-to-l from-slate-900 via-slate-800 to-emerald-900 text-white border-amber-400/80 dark:border-emerald-400/70 shadow-md shadow-emerald-950/20'
                    : 'bg-white dark:bg-slate-900/90 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 shadow-xs hover:border-emerald-300 dark:hover:border-emerald-700 hover:bg-slate-50/90 dark:hover:bg-slate-800/80'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute right-0 top-2 bottom-2 w-1 rounded-l-full bg-amber-400"
                  />
                )}
                <span
                  className={`shrink-0 w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                    isActive
                      ? 'bg-white/15 text-amber-300 ring-1 ring-amber-300/30'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 group-hover:bg-emerald-50 dark:group-hover:bg-emerald-950/50 group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                </span>
                <span className="flex-1 min-w-0 text-[11px] font-semibold leading-tight line-clamp-2 text-right">
                  {tab.label}
                </span>
                {tab.count !== null && tab.count > 0 && (
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded-md font-mono text-[10px] font-bold ${
                      isUrgent
                        ? 'bg-amber-400 text-slate-950 font-black'
                        : isActive
                          ? 'bg-white/20 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Subtle left-edge fade & swipe hint for RTL horizontal scroll */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-slate-50 via-slate-50/75 to-transparent dark:from-slate-900 dark:via-slate-900/75 flex items-center justify-start pl-1"
        >
          <span className="w-5 h-5 rounded-full bg-white/90 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700 shadow-xs flex items-center justify-center text-slate-500 dark:text-slate-300">
            <ChevronLeft className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>

      {/* Active Tab Content Panel Directly Below Navigation */}
      <div className="mt-2 px-4">
      {/* Platform YER financial dashboard — independent from TASKA */}
      {activeTab === 'overview' && (
        <OwnerOverviewMetrics
          stats={stats}
          treasury={treasury}
          pendingSubmissionsCount={pendingSubmissionsCount}
          pendingWithdrawalsCount={pendingWithdrawalsCount}
          isLoading={isLoading}
          onNavigateTab={setActiveTab}
        />
      )}
      {activeTab === 'treasury' && (
        <TreasuryControlView treasury={treasury} onRefreshAll={loadAllAdminData} />
      )}
      {activeTab === 'external_accounts' && (
        <ExternalAccountsView treasury={treasury} onRefreshAll={loadAllAdminData} />
      )}
      {activeTab === 'ledger' && (
        <LedgerAuditView onRefreshAll={loadAllAdminData} />
      )}
      {activeTab === 'reports' && (
        <FinancialReportsView treasury={treasury} />
      )}
      {activeTab === 'taxes' && (
        <TaxManagementView treasury={treasury} onRefreshAll={loadAllAdminData} />
      )}

      {activeTab === 'taska_coin' && isAdmin && (
        <div className="-mx-3 sm:-mx-5">
          <YtEcosystemApp user={user ? { id: user.id, referralCode: (user as any).referralCode } : null} isAdmin={isAdmin} initialTab="admin" />
        </div>
      )}

      {/* DATABASE ERRORS MONITORING TAB */}
      {activeTab === 'db_errors' && <DatabaseErrorsView />}

      {/* 2. SUBMISSIONS DESK */}
      {activeTab === 'submissions' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                مكتب فحص وتدقيق إثباتات المهام
              </h2>
              <p className="text-xs text-slate-500">
                الموافقة تقيد المكافأة آلياً وذرياً في محفظة المستخدم مرة واحدة فقط وتحدث ميزانية المهمة.
              </p>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">المستخدم</th>
                    <th className="py-3 px-4">المهمة</th>
                    <th className="py-3 px-4 font-mono">المكافأة</th>
                    <th className="py-3 px-4">الإثبات المرفق</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4 text-left">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {submissions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        لا توجد أي إثباتات مقدمة حالياً.
                      </td>
                    </tr>
                  ) : (
                    submissions.map((sub) => (
                      <tr key={sub.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-white">{sub.userFullName}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{sub.userPhone}</div>
                        </td>
                        <td className="py-3 px-4 text-slate-800 dark:text-slate-200 max-w-xs">
                          {sub.taskTitle}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-emerald-600">
                          {formatYer(sub.taskRewardYer ?? 0)} ر.ي
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex flex-wrap items-center gap-1.5 max-w-[260px]">
                            {sub.proofImages && sub.proofImages.length > 0 && (
                              <button
                                onClick={() => setPreviewImage(sub.proofImages[0])}
                                className="px-2 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded font-semibold text-[11px] flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                <span>صورة</span>
                              </button>
                            )}
                            {sub.proofCodeNumber && (
                              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded font-mono font-bold text-[10px]">
                                رمز: {sub.proofCodeNumber}
                              </span>
                            )}
                            {sub.proofChoiceAnswer && (
                              <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded font-bold text-[10px]">
                                اختيار: {Array.isArray(sub.proofChoiceAnswer) ? sub.proofChoiceAnswer.join('، ') : sub.proofChoiceAnswer}
                              </span>
                            )}
                            {sub.proofMultiAnswers && sub.proofMultiAnswers.length > 0 && (
                              <span className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 rounded font-bold text-[10px]">
                                {sub.proofMultiAnswers.length} إجابات مدمجة
                              </span>
                            )}
                            {sub.proofMeta?.verifiedSeconds ? (
                              <span className="px-2 py-0.5 bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 rounded font-mono font-bold text-[10px]">
                                تحقق آلي ({sub.proofMeta.verifiedSeconds}ث)
                              </span>
                            ) : null}
                            {sub.proofText && (
                              <span className="text-slate-500 max-w-[180px] truncate block" title={sub.proofText}>
                                {sub.proofText}
                              </span>
                            )}
                            {sub.proofUrl && /^https?:\/\//i.test(sub.proofUrl) && (
                              <a
                                href={sub.proofUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2 py-1 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 rounded font-semibold text-[11px] hover:underline"
                              >
                                رابط
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              sub.status === 'APPROVED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : sub.status === 'REJECTED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {sub.status === 'APPROVED'
                              ? 'معتمد ومصروف'
                              : sub.status === 'REJECTED'
                              ? 'مرفوض'
                              : 'قيد المراجعة'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-left">
                          {sub.status === 'PENDING' ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => handleApproveSubmission(sub)}
                                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors flex items-center gap-1"
                              >
                                <CheckCircle className="w-3.5 h-3.5" />
                                <span>قبول وصرف</span>
                              </button>
                              <button
                                onClick={() => {
                                  setReviewingSubmission(sub);
                                  setRejectReason('');
                                }}
                                className="px-3 py-1 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 rounded-lg transition-colors"
                              >
                                رفض
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">مكتمل المراجعة</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. WITHDRAWALS TAB */}
      {activeTab === 'withdrawals' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              طابور طلبات السحب والمعالجة المالية
            </h2>
            <p className="text-xs text-slate-500">
              قم بتحويل المبلغ عبر الكريمي أو النجم ثم أدخل رقم الحوالة المرجعي لتأكيد الدفع، أو ارفض لإرجاع المبلغ لمحفظة المستفيد.
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">المستفيد</th>
                    <th className="py-3 px-4">الشبكة / الطريقة</th>
                    <th className="py-3 px-4 font-mono">المبلغ المطلوب</th>
                    <th className="py-3 px-4 font-mono text-emerald-600">الصافي للدفع</th>
                    <th className="py-3 px-4">بيانات الحساب / الهاتف</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4 text-left">معالجة التحويل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {withdrawals.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        لا توجد طلبات سحب حالياً.
                      </td>
                    </tr>
                  ) : (
                    withdrawals.map((w) => (
                      <tr key={w.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                          {w.beneficiaryName}
                        </td>
                        <td className="py-3 px-4 font-medium">{w.methodNameAr || w.method}</td>
                        <td className="py-3 px-4 font-mono tabular-nums">{formatYer(w.amount)} ر.ي</td>
                        <td className="py-3 px-4 font-mono font-bold tabular-nums text-emerald-600">
                          {formatYer(w.netAmount)} ر.ي
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                          <div>هاتف: {w.phoneNumber}</div>
                          {w.accountNumber && <div>حساب: {w.accountNumber}</div>}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                              w.status === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : w.status === 'REJECTED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {w.status === 'PAID'
                              ? 'تم الصرف بنجاح'
                              : w.status === 'REJECTED'
                              ? 'مرفوض ومسترجع'
                              : 'بانتظار التحويل'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-left">
                          {w.status === 'PENDING' ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => {
                                  setPayingWithdrawal(w);
                                  setTransferRef('');
                                  setWithdrawingRejectReason('');
                                }}
                                className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition-colors flex items-center gap-1"
                              >
                                <span>إرسال وتأكيد</span>
                              </button>
                            </div>
                          ) : (
                            <div className="text-[11px] font-mono text-slate-400">
                              {w.transferReference ? `مرجع: ${w.transferReference}` : w.rejectionReason}
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. TASKS MANAGEMENT TAB */}
      {/* ADVERTISER CAMPAIGNS MANAGEMENT TAB */}
      {activeTab === 'campaigns' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-emerald-600" />
              <span>إدارة حملات المعلنين وحسابات الضمان</span>
            </h2>
            <p className="text-xs text-slate-500">
              تظهر هنا حملات المعلنين الخارجيين (ليست ممولة من المنصة). تحتفظ الإدارة بالهوية الحقيقية لكل معلن حتى عند إخفاء اسمه عن المستخدمين.
            </p>
          </div>

          {/* Mobile Card Stack (< md) */}
          <div className="md:hidden space-y-3">
            {campaigns.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
                لا توجد حملات معلنين مسجلة حالياً.
              </div>
            ) : (
              campaigns.map((camp) => {
                const statusMeta = getCampaignStatusLabel(camp.status);
                const publicLabel = camp.hideAdvertiserName
                  ? 'معلن عبر يمن تاسك (مخفي عن المستخدمين)'
                  : camp.advertiserDisplayName || camp.advertiserCompany || camp.advertiserName || 'معلن عبر يمن تاسك';

                return (
                  <div
                    key={camp.id}
                    className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 dark:text-white">{camp.title}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                          هوية المعلن الحقيقية: <strong>{camp.advertiserName}</strong>
                          {camp.advertiserCompany ? ` · ${camp.advertiserCompany}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          الظهور للمستخدمين: {publicLabel}
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${statusMeta.cls}`}>
                        {statusMeta.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <span className="text-[10px] text-slate-400 block font-sans">الميزانية / المنجز</span>
                        <span>{formatYer(camp.budgetUnits)} ر.ي ({camp.approvedCount ?? 0}/{camp.slots})</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 block font-sans">رسوم ({camp.feePercentage}%)</span>
                        <span>{formatYer(camp.feeUnits)} ر.ي</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedAdminCampaign(camp)}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>تفاصيل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setInvoiceAdminCampaign(camp)}
                        className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>فاتورة</span>
                      </button>
                      {camp.status === 'pending_approval' && (
                        <button
                          type="button"
                          onClick={() => handleApproveCampaignAdmin(camp)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>اعتماد</span>
                        </button>
                      )}
                      {camp.status === 'pending_start' && (
                        <button
                          type="button"
                          onClick={() => handleStartCampaignAdmin(camp)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>بدء</span>
                        </button>
                      )}
                      {camp.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleSettleCampaignAdmin(camp, 'completed')}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>إكمال</span>
                        </button>
                      )}
                      {(camp.status === 'pending_start' || camp.status === 'active' || camp.status === 'paused') && (
                        <button
                          type="button"
                          onClick={() => handleSettleCampaignAdmin(camp, 'cancelled')}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-bold text-xs flex items-center justify-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>إلغاء</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table (>= md) */}
          <div className="hidden md:block bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">الحملة وهوية المعلن</th>
                    <th className="py-3 px-4 font-mono">الميزانية</th>
                    <th className="py-3 px-4 font-mono">الرسوم (النسبة)</th>
                    <th className="py-3 px-4 font-mono">الضمان المتبقي</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4 text-left">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {campaigns.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-400">
                        لا توجد حملات معلنين مسجلة حالياً.
                      </td>
                    </tr>
                  ) : (
                    campaigns.map((camp) => {
                      const statusMeta = getCampaignStatusLabel(camp.status);
                      return (
                        <tr key={camp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900 dark:text-white">{camp.title}</div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-300">
                              المعلن الفعلي: {camp.advertiserName} {camp.advertiserCompany ? `· ${camp.advertiserCompany}` : ''}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {camp.hideAdvertiserName
                                ? 'مخفي عن المستخدمين (يظهر كـ: معلن عبر يمن تاسك)'
                                : `ظاهر للمستخدمين: ${camp.advertiserDisplayName || camp.advertiserCompany || camp.advertiserName}`}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            <div>{formatYer(camp.budgetUnits)} ر.ي</div>
                            <div className="text-[10px] text-slate-400">{camp.approvedCount ?? 0} / {camp.slots} مهمة</div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums">
                            <div>{formatYer(camp.feeUnits)} ر.ي</div>
                            <div className="text-[10px] text-slate-400">({camp.feePercentage}%)</div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                            <div>مكافآت: {formatYer(camp.budgetEscrowBalance ?? 0)} ر.ي</div>
                            <div className="text-[10px] text-amber-600">رسوم معلقة: {formatYer(camp.feeEscrowBalance ?? 0)} ر.ي</div>
                          </td>
                          <td className="py-3 px-4">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${statusMeta.cls}`}>
                              {statusMeta.label}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-left">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedAdminCampaign(camp)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center gap-1"
                              >
                                <Eye className="w-3 h-3" />
                                <span>تفاصيل</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setInvoiceAdminCampaign(camp)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center gap-1"
                              >
                                <FileText className="w-3 h-3" />
                                <span>فاتورة</span>
                              </button>
                              {camp.status === 'pending_approval' && (
                                <button
                                  type="button"
                                  onClick={() => handleApproveCampaignAdmin(camp)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1"
                                >
                                  <CheckCircle className="w-3 h-3" />
                                  <span>اعتماد</span>
                                </button>
                              )}
                              {camp.status === 'pending_start' && (
                                <button
                                  type="button"
                                  onClick={() => handleStartCampaignAdmin(camp)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] flex items-center gap-1"
                                >
                                  <Play className="w-3 h-3" />
                                  <span>بدء</span>
                                </button>
                              )}
                              {camp.status === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => handleSettleCampaignAdmin(camp, 'completed')}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] flex items-center gap-1"
                                >
                                  <CheckCircle className="w-3 h-3" />
                                  <span>إكمال</span>
                                </button>
                              )}
                              {(camp.status === 'pending_start' || camp.status === 'active' || camp.status === 'paused') && (
                                <button
                                  type="button"
                                  onClick={() => handleSettleCampaignAdmin(camp, 'cancelled')}
                                  className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] flex items-center gap-1"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>إلغاء وتسوية</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'tasks' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">إدارة المهام والكميات المتاحة</h2>
              <p className="text-xs text-slate-500">إنشاء مهام جديدة، تحديد الميزانيات، وضبط شروط الإثبات.</p>
            </div>
            <button
              onClick={() => setIsCreatingTask(!isCreatingTask)}
              className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors flex items-center gap-1.5"
            >
              <PlusCircle className="w-4 h-4" />
              <span>إضافة مهمة جديدة</span>
            </button>
          </div>

          {/* New Task Creator Form */}
          {isCreatingTask && (
            <form
              onSubmit={handleCreateTask}
              className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md space-y-4"
            >
              <h3 className="text-sm font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-2">
                بيانات المهمة الجديدة
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    عنوان المهمة
                  </label>
                  <input
                    type="text"
                    required
                    value={newTaskTitle}
                    onChange={(e) => setNewTaskTitle(e.target.value)}
                    placeholder="مثال: فحص واختبار تسجيل الدخول في تطبيق بنكي يمني"
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    تصنيف المهمة
                  </label>
                  <select
                    value={newTaskCat}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setNewTaskCat(nextCat);
                      setNewTaskMeta((prev) => ({
                        ...prev,
                        taskKind: inferTaskKindFromCategory(nextCat),
                      }));
                    }}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  >
                    <option value="app_testing">تجربة التطبيقات</option>
                    <option value="surveys">الاستبيانات</option>
                    <option value="smart_links">الروابط الذكية</option>
                    <option value="review_ratings">تقييمات خرائط وجوجل</option>
                    <option value="data_entry">إدخال البيانات</option>
                    <option value="social_engagement">التفاعل الاجتماعي</option>
                    <option value="content_writing">كتابة المحتوى</option>
                    <option value="local_services">عروض وخدمات خارجية</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  شرح المهمة والتعليمات
                </label>
                <textarea
                  rows={3}
                  required
                  value={newTaskDesc}
                  onChange={(e) => setNewTaskDesc(e.target.value)}
                  placeholder="اكتب خطوات التنفيذ الواضحة للمستخدمين..."
                  className="w-full p-3 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                />
              </div>

              <TaskBuilderFields
                meta={newTaskMeta}
                onChange={(next) => {
                  setNewTaskMeta(next);
                  if (next.taskKind !== newTaskMeta.taskKind) {
                    setNewTaskCat(mapTaskKindToCategory(next.taskKind));
                  }
                }}
                canFeatureDirectly={true}
              />

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      المكافأة (ريال يمني)
                    </label>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      متاح حتى أقل من 100 ر.ي
                    </span>
                  </div>
                  <input
                    type="number"
                    required
                    min="0.000001"
                    step="any"
                    value={newTaskReward}
                    onChange={(e) => setNewTaskReward(e.target.value)}
                    placeholder="مثال: 0.25 أو 1 أو 10 أو 50..."
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                  {/* Quick reward presets */}
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    {[1, 5, 10, 25, 50, 75, 100, 250, 500].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setNewTaskReward(String(amt))}
                        className={`px-1.5 py-0.5 text-[9px] rounded font-mono transition-colors ${
                          newTaskReward === String(amt)
                            ? 'bg-emerald-600 text-white font-bold'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                        }`}
                      >
                        {amt}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الكمية الإجمالية المطلوبة
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newTaskQty}
                    onChange={(e) => setNewTaskQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الوقت المقدر (بالدقائق)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newTaskTime}
                    onChange={(e) => setNewTaskTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    مدة الصلاحية (أيام - حتى شهر 30)
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max="30"
                    value={newTaskDurationDays}
                    onChange={(e) => setNewTaskDurationDays(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                    {[1, 3, 7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setNewTaskDurationDays(String(d))}
                        className={`px-1 py-0.5 text-[9px] rounded font-mono transition-colors ${
                          newTaskDurationDays === String(d)
                            ? 'bg-emerald-600 text-white font-bold'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {d === 30 ? 'شهر' : d === 7 ? 'أسبوع' : `${d}ج`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Geographic Targeting */}
              <GeoLocationSelector
                mode="multi"
                countryId={newTaskGeo.countryId}
                isNationwide={newTaskGeo.isNationwide}
                targetDivisionIds={newTaskGeo.targetDivisionIds}
                targetDivisions={newTaskGeo.targetDivisions}
                defaultCountryIso2="YE"
                onChange={setNewTaskGeo}
              />

              {/* Live Card Preview Before Publish */}
              <TaskCardLivePreview
                title={newTaskTitle}
                description={newTaskDesc}
                rewardYer={Number(newTaskReward) || 0}
                slots={Number(newTaskQty) || 0}
                timeEstimateMinutes={Number(newTaskTime) || 10}
                category={newTaskCat}
                meta={newTaskMeta}
                locationLabel={newTaskGeo.countryId ? 'نطاق جغرافي محدد' : 'جميع الدول العربية'}
              />

              {/* Total Budget Frozen Notice */}
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs flex items-center justify-between text-emerald-900 dark:text-emerald-200">
                <span>إجمالي ميزانية المهمة (ستخصم بالكامل من محفظة المدير وتُعلق في حساب المهام الجارية):</span>
                <span className="font-mono font-extrabold text-sm">
                  {formatYer(mulMoney(Number(newTaskReward) || 0, Number(newTaskQty) || 0))} ر.ي
                </span>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingTask(false)}
                  className="px-4 py-2 text-xs text-slate-500 hover:bg-slate-100 rounded-lg"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingTask}
                  className="px-6 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 rounded-lg shadow flex items-center gap-2"
                >
                  {isSubmittingTask ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>جارٍ نشر المهمة...</span>
                    </>
                  ) : (
                    <span>نشر المهمة فوراً وتجميد المبلغ</span>
                  )}
                </button>
              </div>
            </form>
          )}

          {/* Tasks Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {tasks.map((t) => {
              const isFeatured = Boolean(t.isFeatured || t.taskMeta?.isFeatured);
              const featuredRequested = Boolean(t.taskMeta?.featuredRequested && !isFeatured);
              return (
                <div
                  key={t.id}
                  className={`p-4 rounded-xl bg-white dark:bg-slate-900 border space-y-3 ${
                    isFeatured
                      ? 'border-amber-400 dark:border-amber-500/80 ring-1 ring-amber-400/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {isFeatured && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold">
                          <Crown className="w-3 h-3" />
                          <span>مميزة</span>
                        </span>
                      )}
                      {featuredRequested && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 text-[10px] font-bold">
                          طلب تمييز
                        </span>
                      )}
                      <span className="font-semibold text-emerald-600">
                        {getTaskKindLabel(t.taskKind, t.category)}
                      </span>
                    </div>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                      t.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-800'
                    }`}>
                      {t.status === 'ACTIVE' ? 'نشطة' : t.status === 'PAUSED' ? 'موقوفة' : 'مكتملة'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <img
                      src={t.imageUrl || getDefaultTaskImageUrl(t.taskKind, isFeatured, t.category)}
                      alt={t.title}
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1">{t.title}</h4>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {t.countryFlag ? `${t.countryFlag} ` : ''}
                        {t.locationLabel || t.countryNameAr || 'جميع الدول العربية'}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between font-mono text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span>المكافأة: {formatYer(t.rewardYer)} ر.ي</span>
                    <span>المكتمل: {t.completedQuantity} / {t.totalQuantity}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditTaskModal(t)}
                        className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded-lg transition-colors"
                        title="تعديل المهمة"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTask(t)}
                        className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg transition-colors"
                        title="حذف المهمة نهائياً"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 5. USERS MANAGEMENT TAB */}
      {activeTab === 'users' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">إدارة المستخدمين ومطابقة الحسابات</h2>
              <p className="text-xs text-slate-500">
                مراقبة الحسابات، تجميد الحسابات المشبوهة، وإجراء تسويات مالية مدققة وموثقة في السجل.
              </p>
            </div>
            <select
              value={userCountryFilter}
              onChange={(e) => setUserCountryFilter(e.target.value)}
              className="w-full sm:w-60 min-h-[40px] px-3 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl"
            >
              <option value="">كل الدول ({usersList.length})</option>
              {adminCountries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.flagEmoji} {c.nameAr}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/30">
            <div>
              <div className="text-xs font-bold text-emerald-800 dark:text-emerald-300">المستخدمون النشطون اليوم</div>
              <div className="mt-1 text-[10px] text-emerald-700/80 dark:text-emerald-400/80">حسب آخر ظهور مسجل بتوقيت اليمن</div>
            </div>
            <div className="text-2xl font-black tabular-nums text-emerald-700 dark:text-emerald-300">{activeTodayCount}</div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="py-3 px-4">الاسم والبيانات</th>
                    <th className="py-3 px-4">الموقع الجغرافي</th>
                    <th className="py-3 px-4">رقم الهاتف</th>
                    <th className="py-3 px-4">آخر ظهور / دخول</th>
                    <th className="py-3 px-4 font-mono">الرصيد المتاح</th>
                    <th className="py-3 px-4 font-mono">الرصيد المعلق</th>
                    <th className="py-3 px-4">المهام المنجزة</th>
                    <th className="py-3 px-4">الحالة</th>
                    <th className="py-3 px-4 text-left">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {usersList
                    .filter((u) => !userCountryFilter || u.countryId === userCountryFilter)
                    .map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                        <div className="flex items-center gap-1.5">
                          <span>{u.fullName}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                            u.role === 'advertiser'
                              ? 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                              : u.role === 'admin'
                              ? 'bg-purple-100 text-purple-800'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          }`}>
                            {u.role === 'advertiser' ? 'معلن' : u.role === 'admin' ? 'مدير' : 'مستخدم'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {u.companyName ? `${u.companyName} · ` : ''}كود: {u.referralCode}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-[200px] truncate" title={u.locationPath || u.city}>
                        {u.countryFlag ? `${u.countryFlag} ` : ''}{u.locationPath || u.city || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono">{u.phone}</td>
                      <td className="py-3 px-4 min-w-[150px]">
                        <div className="font-semibold text-slate-700 dark:text-slate-200">
                          {u.lastSeenAt ? new Date(u.lastSeenAt).toLocaleString('ar-YE', { dateStyle: 'short', timeStyle: 'short' }) : 'لا يوجد نشاط مسجل'}
                        </div>
                        <div className="mt-1 text-[10px] text-slate-400">
                          {u.lastSignInAt ? `آخر دخول: ${new Date(u.lastSignInAt).toLocaleString('ar-YE', { dateStyle: 'short', timeStyle: 'short' })}` : 'لا يوجد سجل دخول'}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-bold text-emerald-600 tabular-nums">
                        {formatYer(u.wallet?.availableBalance ?? 0)} ر.ي
                      </td>
                      <td className="py-3 px-4 font-mono text-amber-600 tabular-nums">
                        {formatYer(u.wallet?.pendingBalance ?? 0)} ر.ي
                      </td>
                      <td className="py-3 px-4 font-mono">{u.completedCount || 0}</td>
                      <td className="py-3 px-4">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            u.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : u.status === 'pending'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {u.status === 'active' ? 'نشط' : u.status === 'pending' ? 'بانتظار الاعتماد' : 'مجمد'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-left">
                        <div className="flex items-center justify-end gap-2">
                          {u.status === 'pending' && (
                            <button
                              onClick={() => handleToggleUserStatus(u)}
                              className="px-2.5 py-1 text-[11px] font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                            >
                              اعتماد المعلن
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setAdjustingUser(u);
                              setAdjustAmount('500');
                              setAdjustReason('');
                            }}
                            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 rounded-lg"
                          >
                            {u.role === 'advertiser' ? 'شحن / تسوية رصيد' : 'تسوية رصيد'}
                          </button>
                          <button
                            onClick={() => handleToggleUserStatus(u)}
                            className={`p-1 rounded-lg ${
                              u.status === 'active'
                                ? 'text-rose-600 hover:bg-rose-50'
                                : 'text-emerald-600 hover:bg-emerald-50'
                            }`}
                            title={u.status === 'active' ? 'تجميد الحساب' : 'تفعيل الحساب'}
                          >
                            {u.status === 'active' ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Old static reports block removed; handled by <FinancialReportsView /> */}

      {/* 7. SETTINGS TAB */}
      {activeTab === 'settings' && (settings ? (
        <div className="space-y-6 max-w-2xl">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-6">
            <h2 className="text-base font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-3">
              إعدادات النظام والرسوم والحدود
            </h2>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/20 space-y-2">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                نغمة إشعارات التطبيق الموحدة
              </label>
              <select
                value={settings.notificationSound || 'soft_chime'}
                onChange={(e) => setSettings({ ...settings, notificationSound: e.target.value as 'soft_chime' | 'classic_chime' | 'bright_ping' })}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="soft_chime">هادئة — نغمتان لطيفتان (الافتراضية)</option>
                <option value="classic_chime">كلاسيكية — ثلاث نغمات متتابعة</option>
                <option value="bright_ping">تنبيه واضح — نغمة قصيرة</option>
              </select>
              <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">
                تُحفظ في قاعدة البيانات وتُستخدم مركزياً عند وصول إشعار جديد داخل التطبيق. يمكن لكل مستخدم كتم الصوت من قائمة الإشعارات.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  الحد الأدنى للسحب (ر.ي)
                </label>
                <input
                  type="number"
                  value={settings.minWithdrawal}
                  onChange={(e) => setSettings({ ...settings, minWithdrawal: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  الحد الأقصى للسحب (ر.ي)
                </label>
                <input
                  type="number"
                  value={settings.maxWithdrawal}
                  onChange={(e) => setSettings({ ...settings, maxWithdrawal: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  نسبة رسوم الصرافة الافتراضية (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={settings.defaultFeePercentage}
                  onChange={(e) => setSettings({ ...settings, defaultFeePercentage: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  مكافأة دعوة الصديق (ر.ي)
                </label>
                <input
                  type="number"
                  value={settings.referralBonus}
                  onChange={(e) => setSettings({ ...settings, referralBonus: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                  نسبة رسوم المنصة على حملات المعلنين (%)
                </label>
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                  الافتراضي: 20%
                </span>
              </div>
              <input
                type="number"
                min="0"
                max="50"
                step="0.5"
                value={settings.advertiserCampaignFeePercentage ?? 20}
                onChange={(e) =>
                  setSettings({ ...settings, advertiserCampaignFeePercentage: Number(e.target.value) })
                }
                className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                تُطبق هذه النسبة على الحملات الجديدة عند إنشائها فقط، وتُحفظ تاريخياً داخل كل حملة دون التأثير على الحملات السابقة.
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!user || user.role !== 'admin') {
                  showToast('ليس لديك صلاحية تعديل إعدادات النظام.', 'error');
                  return;
                }
                openConfirmModal({
                  title: 'حفظ إعدادات المنصة',
                  message: 'هل تريد حفظ إعدادات المنصة، بما فيها نغمة الإشعارات الموحدة؟',
                  confirmLabel: 'تأكيد الحفظ',
                  cancelLabel: 'إلغاء',
                  variant: 'primary',
                  onConfirm: async () => {
                    try {
                      await api.updateAdminSettings(settings);
                      showToast('تم حفظ الإعدادات بنجاح.', 'success');
                    } catch (err: any) {
                      showToast(err.message || 'فشل حفظ الإعدادات', 'error');
                    }
                  },
                });
              }}
              className="px-6 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl shadow transition-colors"
            >
              حفظ التغييرات
            </button>
          </div>

          {/* Admin Broadcast Notification Card */}
          <form
            onSubmit={handleSendBroadcast}
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <Send className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                إرسال إشعار إداري جماعي للمستخدمين (مع Push في الخلفية)
              </h3>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                عنوان الإشعار
              </label>
              <input
                type="text"
                required
                value={broadcastTitle}
                onChange={(e) => setBroadcastTitle(e.target.value)}
                placeholder="مثال: مهام جديدة بمكافآت مضاعفة متاحة الآن!"
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                نص الإشعار
              </label>
              <textarea
                rows={3}
                required
                value={broadcastMessage}
                onChange={(e) => setBroadcastMessage(e.target.value)}
                placeholder="اكتب رسالة التنبيه التي ستصل إلى جرس الإشعارات وإشعارات الجهاز..."
                className="w-full p-3 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={isBroadcasting}
              className="px-5 py-2.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl inline-flex items-center gap-2"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{isBroadcasting ? 'جارٍ الإرسال...' : 'إرسال الإشعار للجميع'}</span>
            </button>
          </form>
        </div>
      ) : (
        <div className="max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-5 text-right dark:border-amber-900/50 dark:bg-amber-950/20">
          <h2 className="font-bold text-slate-900 dark:text-white">إعدادات المنصة غير محمّلة</h2>
          <p className="mt-2 text-xs leading-6 text-slate-600 dark:text-slate-300">
            صفحة الإعدادات متاحة للمدير، لكن تعذر جلب بيانات الإعدادات من الخادم. لم نعرض قيماً افتراضية قابلة للحفظ حتى لا يتم استبدال إعداداتك الحالية بالخطأ.
          </p>
          <button
            type="button"
            onClick={async () => {
              try {
                const result = await api.getSettings();
                if (result?.settings) setSettings(result.settings);
                else showToast('لم تصل إعدادات من الخادم بعد.', 'error');
              } catch (err: any) {
                showToast(err.message || 'تعذر تحميل إعدادات المنصة.', 'error');
              }
            }}
            className="mt-4 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
          >
            إعادة تحميل الإعدادات
          </button>
        </div>
      ))}

      {/* MODAL: Reject Submission */}
      {reviewingSubmission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              رفض إثبات المهمة
            </h3>
            <p className="text-xs text-slate-500">
              المهمة: "{reviewingSubmission.taskTitle}". يرجى تحديد سبب الرفض لتنبيه المستخدم.
            </p>
            <textarea
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="مثال: الصورة المرفقة غير واضحة، أو لم يتم إكمال خطوات الاستبيان..."
              className="w-full p-3 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReviewingSubmission(null)}
                className="px-4 py-2 text-xs text-slate-500 hover:bg-slate-100 rounded-lg"
              >
                إلغاء
              </button>
              <button
                onClick={() => handleRejectSubmission(reviewingSubmission)}
                className="px-5 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
              >
                تأكيد الرفض
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Pay or Reject Withdrawal */}
      {payingWithdrawal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              معالجة طلب السحب المالي
            </h3>
            <div className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-xl text-xs space-y-1 font-mono">
              <div>المستفيد: <strong>{payingWithdrawal.beneficiaryName}</strong></div>
              <div>الهاتف: {payingWithdrawal.phoneNumber}</div>
              <div>الصافي المطلوب تحويله: <strong className="text-emerald-600">{formatYer(payingWithdrawal.netAmount)} ر.ي</strong></div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                رقم الحوالة المرجعي (Reference Code)
              </label>
              <input
                type="text"
                value={transferRef}
                onChange={(e) => setTransferRef(e.target.value)}
                placeholder="مثال: KUR-998822 أو NAJM-771122"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="block text-xs text-rose-600 dark:text-rose-400 font-semibold mb-1">
                أو سبب الرفض (لاسترجاع الرصيد للمستخدم):
              </label>
              <input
                type="text"
                value={withdrawingRejectReason}
                onChange={(e) => setWithdrawingRejectReason(e.target.value)}
                placeholder="مثال: رقم الحساب المدخل غير مطابق للاسم..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div className="flex justify-between items-center pt-2">
              <button
                type="button"
                onClick={() => setPayingWithdrawal(null)}
                className="px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 rounded-lg"
              >
                إلغاء
              </button>
              <div className="flex gap-2">
                {withdrawingRejectReason ? (
                  <button
                    onClick={() => handleRejectWithdrawal(payingWithdrawal)}
                    className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                  >
                    رفض واسترجاع الرصيد
                  </button>
                ) : (
                  <button
                    onClick={() => handleConfirmPayout(payingWithdrawal)}
                    className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                  >
                    تأكيد إرسال الحوالة
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Audited Balance Adjustment */}
      {adjustingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-in fade-in">
          <form
            onSubmit={handleAdjustBalance}
            className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              تسوية وتعديل رصيد مدقق للمستخدم
            </h3>
            <p className="text-xs text-slate-500">
              المستخدم: {adjustingUser.fullName} (رقم الهاتف: {adjustingUser.phone})
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                المبلغ المراد إضافته (+) أو خصمه (-) بالريال اليمني
              </label>
              <input
                type="number"
                required
                step="any"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                placeholder="مثال: 500 أو -500 أو 0.5"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                سبب التعديل الإداري (إلزامي للتدقيق المالي)
              </label>
              <textarea
                rows={2}
                required
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="مثال: تعويض عن مهمة معلقة أو تصحيح خطأ إدخال..."
                className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAdjustingUser(null)}
                className="px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
              >
                تنفيذ التسوية وتوثيقها
              </button>
            </div>
          </form>
        </div>
      )}
      </div>

      {/* Image Preview Lightbox */}
      {previewImage && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative max-w-2xl w-full bg-slate-900 rounded-2xl overflow-hidden p-2">
            <button
              onClick={() => setPreviewImage(null)}
              className="absolute top-4 left-4 z-10 p-2 bg-slate-950/70 text-white rounded-full hover:bg-slate-950"
            >
              <X className="w-5 h-5" />
            </button>
            <SecureImageView
              storagePathOrUrl={previewImage}
              alt="صورة الإثبات"
              className="w-full max-h-[80vh] object-contain rounded-xl"
            />
          </div>
        </div>
      )}
      {/* Admin Campaign Details & Invoice Modals */}
      <CampaignDetailsModal
        campaign={selectedAdminCampaign}
        isAdminView={true}
        onClose={() => setSelectedAdminCampaign(null)}
        onOpenInvoice={(camp) => {
          setSelectedAdminCampaign(null);
          setInvoiceAdminCampaign(camp);
        }}
        onStart={handleStartCampaignAdmin}
        onSettle={handleSettleCampaignAdmin}
      />

      <CampaignInvoiceModal
        campaign={invoiceAdminCampaign}
        isAdminView={true}
        onClose={() => setInvoiceAdminCampaign(null)}
      />

      {/* MODAL: Edit Existing Task (Non-Financial Fields Only) */}
      {editingTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-in fade-in"
          onClick={() => setEditingTask(null)}
        >
          <form
            onSubmit={handleSaveTaskEdit}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  تعديل بيانات المهمة
                </h3>
                <p className="text-[11px] text-slate-500">
                  تعديل العنوان والوصف والنوع وحالة التمييز دون المساس بالميزانية المحجوزة أو المكافأة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="p-2 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  عنوان المهمة
                </label>
                <input
                  type="text"
                  required
                  value={editTaskTitle}
                  onChange={(e) => setEditTaskTitle(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الحالة
                  </label>
                  <select
                    value={editTaskStatus}
                    onChange={(e) => setEditTaskStatus(e.target.value as TaskItem['status'])}
                    className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  >
                    <option value="ACTIVE">نشطة</option>
                    <option value="PAUSED">موقوفة مؤقتاً</option>
                    <option value="COMPLETED">مكتملة</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الوقت المقدر (د)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={editTaskTime}
                    onChange={(e) => setEditTaskTime(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                شرح المهمة
              </label>
              <textarea
                rows={3}
                required
                value={editTaskDesc}
                onChange={(e) => setEditTaskDesc(e.target.value)}
                className="w-full p-3 text-xs bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
              />
            </div>

            <TaskBuilderFields
              meta={editTaskMeta}
              onChange={(next) => {
                setEditTaskMeta(next);
                if (next.taskKind !== editTaskMeta.taskKind) {
                  setEditTaskCat(mapTaskKindToCategory(next.taskKind));
                }
              }}
              canFeatureDirectly={true}
            />

            <TaskCardLivePreview
              title={editTaskTitle}
              description={editTaskDesc}
              rewardYer={editingTask.rewardYer}
              slots={editingTask.totalQuantity}
              timeEstimateMinutes={Number(editTaskTime) || 10}
              category={editTaskCat}
              meta={editTaskMeta}
              locationLabel={editingTask.locationLabel || editingTask.countryNameAr || 'جميع الدول العربية'}
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setEditingTask(null)}
                className="px-4 py-2 text-xs text-slate-500 hover:bg-slate-100 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isSavingTaskEdit}
                className="px-5 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
              >
                {isSavingTaskEdit ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
