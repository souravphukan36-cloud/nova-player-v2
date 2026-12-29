import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
  collection,
  query,
  limit,
  onSnapshot,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  Users,
  Search,
  Mail,
  Check,
  Copy,
  RefreshCw,
  Smartphone,
  ShieldBan,
  ShieldCheck,
  UserPlus,
  X,
  AlertCircle,
  CheckCircle2,
  Trash2,
  KeyRound,
} from 'lucide-react';
import {
  db,
  auth,
  ADMIN_OWNER_EMAIL,
  OperationType,
  handleFirestoreError,
} from '../lib/firebase';
import { getAuthHeaders } from '../services/memberAuthService';
import { getApiBaseUrl } from '../services/apiConfig';

interface AccessRequestDoc {
  id: string;
  name: string;
  email: string;
  phone?: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt?: Timestamp | null;
  decidedAt?: Timestamp | null;
  decidedByEmail?: string;
  memberId?: string;
}

interface MemberDoc {
  id: string;
  name: string;
  email: string;
  phone?: string;
  status: 'active' | 'blocked';
  codeHash: string;
  codeSalt: string;
  codeHint: string;
  codeVersion: number;
  boundDeviceId?: string | null;
  boundDeviceLabel?: string | null;
  deviceBoundAt?: number | null;
  lastLoginAt?: number | null;
  emailStatus?: 'sent' | 'failed' | 'pending' | 'not_configured';
  emailSentAt?: number | null;
  requestId?: string | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

interface ServerRegistryMember {
  id: string;
  name: string;
  email: string;
  phone?: string;
  status: 'active' | 'blocked';
  codeHint: string;
  codeVersion: number;
  boundDeviceId?: string | null;
  boundDeviceLabel?: string | null;
  deviceBoundAt?: number | null;
  lastLoginAt?: number | null;
  emailStatus?: 'sent' | 'failed' | 'pending' | 'not_configured';
  emailSentAt?: number | null;
  createdAtMs?: number;
  updatedAtMs?: number;
}

interface AdminMembersPanelProps {
  firebaseReady: boolean;
  onRequireGoogleSignIn?: () => void;
}

type FilterKey = 'all' | 'pending' | 'active' | 'blocked';

function formatShortDate(ts?: Timestamp | number | null): string {
  if (!ts) return '—';
  const ms = typeof ts === 'number' ? ts : ts.toMillis?.() || 0;
  if (!ms) return '—';
  return new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getEmailLabel(status?: string): string {
  switch (status) {
    case 'sent':
      return 'Email sent';
    case 'failed':
      return 'Email failed';
    case 'not_configured':
      return 'Manual share';
    default:
      return 'Email pending';
  }
}

export const AdminMembersPanel: React.FC<AdminMembersPanelProps> = ({
  firebaseReady,
  onRequireGoogleSignIn,
}) => {
  const [requests, setRequests] = useState<AccessRequestDoc[]>([]);
  const [members, setMembers] = useState<MemberDoc[]>([]);
  const [serverRegistry, setServerRegistry] = useState<Record<string, ServerRegistryMember>>({});
  const [loading, setLoading] = useState(true);
  const [firestoreError, setFirestoreError] = useState<string | null>(null);

  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');

  // Gmail SMTP status
  const [emailConfig, setEmailConfig] = useState<{ configured: boolean; senderHint: string | null } | null>(null);

  // Action busy state
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // One-time manual code display modal
  const [manualCodeModal, setManualCodeModal] = useState<{
    name: string;
    email: string;
    code: string;
    reason: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  // Confirm modal
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    body: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Add member manually modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [addName, setAddName] = useState('');
  const [addEmail, setAddEmail] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const fetchEmailStatus = useCallback(async () => {
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(`${apiBase}/api/admin/access/email-status`, {
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        setEmailConfig({
          configured: Boolean(data.configured),
          senderHint: data.senderHint || null,
        });
      }
    } catch {}
  }, []);

  const syncMembersToServer = useCallback(async (docsList: MemberDoc[]) => {
    try {
      const apiBase = getApiBaseUrl();
      const payload = docsList.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        phone: m.phone || '',
        status: m.status,
        codeHash: m.codeHash,
        codeSalt: m.codeSalt,
        codeHint: m.codeHint,
        codeVersion: m.codeVersion,
        boundDeviceId: m.boundDeviceId || null,
        boundDeviceLabel: m.boundDeviceLabel || null,
        deviceBoundAt: m.deviceBoundAt || null,
        lastLoginAt: m.lastLoginAt || null,
        emailStatus: m.emailStatus || 'pending',
        emailSentAt: m.emailSentAt || null,
        requestId: m.requestId || null,
        createdAtMs: m.createdAt?.toMillis?.() || Date.now(),
        updatedAtMs: m.updatedAt?.toMillis?.() || Date.now(),
      }));
      const res = await fetch(`${apiBase}/api/admin/access/sync`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ members: payload }),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.members)) {
          const map: Record<string, ServerRegistryMember> = {};
          for (const sm of data.members) map[sm.id] = sm;
          setServerRegistry(map);
        }
      }
    } catch {}
  }, []);

  const refreshServerRegistry = useCallback(async () => {
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(`${apiBase}/api/admin/access/registry`, {
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.members)) {
          const map: Record<string, ServerRegistryMember> = {};
          for (const sm of data.members) map[sm.id] = sm;
          setServerRegistry(map);
        }
      }
    } catch {}
  }, []);

  useEffect(() => {
    fetchEmailStatus();
    refreshServerRegistry();
  }, [fetchEmailStatus, refreshServerRegistry]);

  // Subscribe to Firestore collections only when Firebase Admin is signed in
  useEffect(() => {
    if (!firebaseReady) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setFirestoreError(null);
    let loadedReq = false;
    let loadedMem = false;
    const maybeDone = () => {
      if (loadedReq && loadedMem) setLoading(false);
    };

    const reqQuery = query(collection(db, 'accessRequests'), limit(100));
    const memQuery = query(collection(db, 'members'), limit(100));

    const unsubReq = onSnapshot(
      reqQuery,
      (snap) => {
        const rows: AccessRequestDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AccessRequestDoc, 'id'>),
        }));
        rows.sort((a, b) => (b.requestedAt?.toMillis?.() || 0) - (a.requestedAt?.toMillis?.() || 0));
        setRequests(rows);
        loadedReq = true;
        maybeDone();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'accessRequests');
        } catch {}
        setFirestoreError('Could not load Firestore requests. Sign in with the owner Google account.');
        loadedReq = true;
        maybeDone();
      }
    );

    const unsubMem = onSnapshot(
      memQuery,
      (snap) => {
        const rows: MemberDoc[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MemberDoc, 'id'>),
        }));
        rows.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setMembers(rows);
        syncMembersToServer(rows);
        loadedMem = true;
        maybeDone();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, 'members');
        } catch {}
        setFirestoreError('Could not load Firestore members. Sign in with the owner Google account.');
        loadedMem = true;
        maybeDone();
      }
    );

    return () => {
      unsubReq();
      unsubMem();
    };
  }, [firebaseReady, syncMembersToServer]);

  // Unified member view merging Firestore doc + live server device binding state
  const mergedMembers = useMemo(() => {
    const byId = new Map<string, MemberDoc & { liveDeviceLabel?: string | null; liveDeviceBound?: boolean; liveLastLoginAt?: number | null }>();
    for (const m of members) {
      const srv = serverRegistry[m.id];
      const deviceBoundId = srv?.boundDeviceId ?? m.boundDeviceId ?? null;
      byId.set(m.id, {
        ...m,
        boundDeviceId: deviceBoundId,
        liveDeviceBound: Boolean(deviceBoundId),
        liveDeviceLabel: srv?.boundDeviceLabel ?? m.boundDeviceLabel ?? null,
        liveLastLoginAt: Math.max(srv?.lastLoginAt || 0, m.lastLoginAt || 0) || null,
        emailStatus: srv?.emailStatus ?? m.emailStatus,
      });
    }
    return Array.from(byId.values());
  }, [members, serverRegistry]);

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests]
  );

  const counts = useMemo(() => {
    const active = mergedMembers.filter((m) => m.status === 'active').length;
    const blocked = mergedMembers.filter((m) => m.status === 'blocked').length;
    const pending = pendingRequests.length;
    return {
      all: pending + mergedMembers.length,
      pending,
      active,
      blocked,
    };
  }, [pendingRequests, mergedMembers]);

  const q = search.trim().toLowerCase();
  const visiblePending = useMemo(() => {
    if (filter !== 'all' && filter !== 'pending') return [];
    if (!q) return pendingRequests;
    return pendingRequests.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        (r.phone || '').toLowerCase().includes(q)
    );
  }, [pendingRequests, filter, q]);

  const visibleMembers = useMemo(() => {
    let list = mergedMembers;
    if (filter === 'pending') return [];
    if (filter === 'active') list = list.filter((m) => m.status === 'active');
    if (filter === 'blocked') list = list.filter((m) => m.status === 'blocked');
    if (!q) return list;
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        (m.phone || '').toLowerCase().includes(q)
    );
  }, [mergedMembers, filter, q]);

  const handleApproveRequest = async (reqItem: {
    id?: string;
    name: string;
    email: string;
    phone?: string;
  }) => {
    const actionKey = reqItem.id || reqItem.email;
    setBusyId(actionKey);
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(`${apiBase}/api/admin/access/approve`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          requestId: reqItem.id || null,
          name: reqItem.name,
          email: reqItem.email,
          phone: reqItem.phone || '',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not approve member.');
      }

      const srvMember = data.member;
      if (firebaseReady) {
        const memberPayload: Record<string, unknown> = {
          name: srvMember.name,
          email: srvMember.email,
          status: 'active',
          codeHash: srvMember.codeHash,
          codeSalt: srvMember.codeSalt,
          codeHint: srvMember.codeHint,
          codeVersion: srvMember.codeVersion,
          boundDeviceId: null,
          boundDeviceLabel: null,
          deviceBoundAt: null,
          lastLoginAt: srvMember.lastLoginAt || null,
          emailStatus: data.emailStatus || 'pending',
          emailSentAt: srvMember.emailSentAt || null,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (srvMember.phone) memberPayload.phone = srvMember.phone;
        if (reqItem.id) memberPayload.requestId = reqItem.id;

        await setDoc(doc(db, 'members', srvMember.id), memberPayload);

        if (reqItem.id) {
          await updateDoc(doc(db, 'accessRequests', reqItem.id), {
            status: 'approved',
            decidedAt: serverTimestamp(),
            decidedByEmail: auth.currentUser?.email || ADMIN_OWNER_EMAIL,
            memberId: srvMember.id,
          });
        }
      }

      setServerRegistry((prev) => ({
        ...prev,
        [srvMember.id]: srvMember,
      }));

      if (data.manualCode) {
        setCopiedCode(false);
        setManualCodeModal({
          name: srvMember.name,
          email: srvMember.email,
          code: data.manualCode,
          reason:
            data.emailStatus === 'not_configured'
              ? 'Gmail auto-email is not configured yet. Copy and send this code privately (shown once).'
              : 'Gmail delivery failed. Copy and send this code privately (shown once).',
        });
      } else {
        showToast('success', `Approved and emailed access code to ${srvMember.email}`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Approval failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (reqItem: AccessRequestDoc) => {
    setBusyId(reqItem.id);
    try {
      await updateDoc(doc(db, 'accessRequests', reqItem.id), {
        status: 'rejected',
        decidedAt: serverTimestamp(),
        decidedByEmail: auth.currentUser?.email || ADMIN_OWNER_EMAIL,
      });
      showToast('success', `Rejected request from ${reqItem.email}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not reject request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRegenerateCode = async (member: MemberDoc) => {
    setBusyId(member.id);
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(`${apiBase}/api/admin/access/regenerate`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          memberId: member.id,
          email: member.email,
          name: member.name,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not regenerate code.');
      }

      const srvMember = data.member;
      if (firebaseReady) {
        await updateDoc(doc(db, 'members', member.id), {
          codeHash: srvMember.codeHash,
          codeSalt: srvMember.codeSalt,
          codeHint: srvMember.codeHint,
          codeVersion: srvMember.codeVersion,
          boundDeviceId: null,
          boundDeviceLabel: null,
          deviceBoundAt: null,
          emailStatus: data.emailStatus || 'pending',
          emailSentAt: srvMember.emailSentAt || null,
          updatedAt: serverTimestamp(),
        });
      }

      setServerRegistry((prev) => ({ ...prev, [member.id]: srvMember }));

      if (data.manualCode) {
        setCopiedCode(false);
        setManualCodeModal({
          name: member.name,
          email: member.email,
          code: data.manualCode,
          reason:
            data.emailStatus === 'not_configured'
              ? 'New code created and old device cleared. Gmail SMTP is not set yet — copy and share once.'
              : 'New code created, but email failed. Copy and share once.',
        });
      } else {
        showToast('success', `New code generated and emailed to ${member.email}`);
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Regenerate failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleResetDevice = async (member: MemberDoc) => {
    setBusyId(member.id);
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(`${apiBase}/api/admin/access/reset-device`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ memberId: member.id }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not reset device.');
      }

      const srvMember = data.member;
      if (firebaseReady) {
        await updateDoc(doc(db, 'members', member.id), {
          boundDeviceId: null,
          boundDeviceLabel: null,
          deviceBoundAt: null,
          codeVersion: srvMember.codeVersion,
          updatedAt: serverTimestamp(),
        });
      }
      setServerRegistry((prev) => ({ ...prev, [member.id]: srvMember }));
      showToast('success', `Device lock cleared for ${member.name}. They can sign in on a new phone.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Reset device failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetStatus = async (member: MemberDoc, nextStatus: 'active' | 'blocked') => {
    setBusyId(member.id);
    try {
      const apiBase = getApiBaseUrl();
      const res = await fetch(`${apiBase}/api/admin/access/set-status`, {
        method: 'POST',
        credentials: 'include',
        headers: getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ memberId: member.id, status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Could not update member status.');
      }

      const srvMember = data.member;
      if (firebaseReady) {
        await updateDoc(doc(db, 'members', member.id), {
          status: nextStatus,
          codeVersion: srvMember.codeVersion,
          updatedAt: serverTimestamp(),
        });
      }
      setServerRegistry((prev) => ({ ...prev, [member.id]: srvMember }));
      showToast(
        'success',
        nextStatus === 'blocked'
          ? `${member.name} has been blocked and signed out.`
          : `${member.name} is active again.`
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteMember = async (member: MemberDoc) => {
    setBusyId(member.id);
    try {
      const apiBase = getApiBaseUrl();
      await fetch(`${apiBase}/api/admin/access/member/${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: getAuthHeaders(),
      });
      if (firebaseReady) {
        await deleteDoc(doc(db, 'members', member.id));
      }
      setServerRegistry((prev) => {
        const copy = { ...prev };
        delete copy[member.id];
        return copy;
      });
      showToast('success', `Removed ${member.email}`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addName.trim() || !addEmail.trim()) return;
    setIsAdding(true);
    await handleApproveRequest({
      name: addName.trim(),
      email: addEmail.trim().toLowerCase(),
      phone: addPhone.trim() || undefined,
    });
    setIsAdding(false);
    setShowAddModal(false);
    setAddName('');
    setAddEmail('');
    setAddPhone('');
  };

  const handleCopyCode = () => {
    if (!manualCodeModal?.code) return;
    navigator.clipboard?.writeText(manualCodeModal.code).catch(() => {});
    setCopiedCode(true);
  };

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
            <Users className="w-5 h-5 text-violet-400" />
            <span>Private Members & Approvals</span>
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Approve friend requests, issue 1-device access codes, reset devices, or block accounts instantly.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              fetchEmailStatus();
              refreshServerRegistry();
            }}
            className="min-h-[40px] px-3 rounded-xl border border-white/12 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-neutral-200 inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            disabled={!firebaseReady}
            className="min-h-[40px] px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>Add Member</span>
          </button>
        </div>
      </div>

      {/* Gmail SMTP status strip */}
      {emailConfig && (
        <div
          className={`px-4 py-3 rounded-xl border flex items-center gap-2.5 text-xs ${
            emailConfig.configured
              ? 'bg-emerald-500/[0.08] border-emerald-500/25 text-emerald-200'
              : 'bg-amber-500/[0.08] border-amber-500/25 text-amber-200'
          }`}
        >
          <Mail className="w-4 h-4 shrink-0" />
          {emailConfig.configured ? (
            <span>
              Automatic email ready via <strong className="font-mono">{emailConfig.senderHint}</strong>.
            </span>
          ) : (
            <span>
              Set <strong className="font-mono">GMAIL_USER</strong> and{' '}
              <strong className="font-mono">GMAIL_APP_PASSWORD</strong> in Settings → Secrets for auto-email. Until then, approving shows a one-time Copy Code popup.
            </span>
          )}
        </div>
      )}

      {/* Firebase owner sign-in prompt if signed in via password only */}
      {!firebaseReady && (
        <div className="p-4 rounded-xl bg-[#0D1017] border border-violet-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-violet-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-white">Connect Owner Google Account</div>
              <p className="text-xs text-neutral-400 mt-0.5">
                Sign in with <span className="font-mono text-neutral-200">{ADMIN_OWNER_EMAIL}</span> to view live Firestore requests and save approved members securely.
              </p>
            </div>
          </div>
          {onRequireGoogleSignIn && (
            <button
              type="button"
              onClick={onRequireGoogleSignIn}
              className="min-h-[40px] px-4 rounded-xl bg-white text-black text-xs font-semibold hover:bg-neutral-200 transition-colors shrink-0"
            >
              Sign in with Google
            </button>
          )}
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            toast.type === 'success'
              ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-200'
              : 'bg-red-500/12 border-red-500/30 text-red-200'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          )}
          <span>{toast.text}</span>
        </div>
      )}

      {firestoreError && (
        <div className="px-4 py-3 rounded-xl border bg-red-500/10 border-red-500/25 text-red-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{firestoreError}</span>
        </div>
      )}

      {/* Filter tabs + Search bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 border-b border-white/10 pb-px overflow-x-auto">
          {([
            ['all', 'All', counts.all],
            ['pending', 'Pending', counts.pending],
            ['active', 'Active', counts.active],
            ['blocked', 'Blocked', counts.blocked],
          ] as [FilterKey, string, number][]).map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                filter === key
                  ? 'border-violet-500 text-white'
                  : 'border-transparent text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {label} <span className="font-mono tabular-nums text-neutral-500 ml-1">{count}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email..."
            className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-black border border-white/12 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-violet-500 transition-colors"
          />
        </div>
      </div>

      {/* Unified list surface */}
      <div className="rounded-2xl bg-[#0B0E14] border border-white/10 overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : visiblePending.length === 0 && visibleMembers.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2">
            <Users className="w-7 h-7 mx-auto text-neutral-600" />
            <p className="text-sm font-medium text-neutral-300">
              {filter === 'pending'
                ? 'No pending requests'
                : filter === 'blocked'
                ? 'No blocked members'
                : 'No members yet'}
            </p>
            <p className="text-xs text-neutral-500">
              Friends who submit the Request Access form will appear here for approval.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.07]">
            {/* Pending Requests */}
            {visiblePending.map((reqItem) => {
              const isBusy = busyId === reqItem.id;
              return (
                <div
                  key={`req-${reqItem.id}`}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white truncate">
                        {reqItem.name}
                      </span>
                      <span className="text-[11px] font-medium text-amber-300">
                        · Pending Approval
                      </span>
                    </div>
                    <div className="text-xs text-neutral-400 font-mono truncate">
                      {reqItem.email}
                      {reqItem.phone ? ` · ${reqItem.phone}` : ''}
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      Requested {formatShortDate(reqItem.requestedAt)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleApproveRequest(reqItem)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>{isBusy ? 'Approving...' : 'Approve & Send Code'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        setConfirmAction({
                          title: 'Reject access request?',
                          body: `${reqItem.name} (${reqItem.email}) will not receive an access code.`,
                          confirmLabel: 'Reject Request',
                          danger: true,
                          onConfirm: () => handleRejectRequest(reqItem),
                        })
                      }
                      className="min-h-[38px] px-3 rounded-xl border border-white/12 text-neutral-300 hover:text-red-300 hover:border-red-500/30 text-xs font-medium transition-colors"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Approved & Blocked Members */}
            {visibleMembers.map((member) => {
              const isBusy = busyId === member.id;
              const isBlocked = member.status === 'blocked';
              return (
                <div
                  key={`mem-${member.id}`}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-white truncate">
                        {member.name}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          isBlocked ? 'text-red-400' : 'text-emerald-400'
                        }`}
                      >
                        · {isBlocked ? 'Blocked' : 'Active'}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-neutral-500">
                        · {member.codeHint}
                      </span>
                    </div>

                    <div className="text-xs text-neutral-400 font-mono truncate">
                      {member.email}
                      {member.phone ? ` · ${member.phone}` : ''}
                    </div>

                    <div className="text-[11px] text-neutral-500 flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <Smartphone className="w-3 h-3" />
                        {member.liveDeviceBound
                          ? `Locked: ${member.liveDeviceLabel || '1 Device'}`
                          : 'Waiting for first device'}
                      </span>
                      <span>· {getEmailLabel(member.emailStatus)}</span>
                      {member.liveLastLoginAt ? (
                        <span>· Last seen {formatShortDate(member.liveLastLoginAt)}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRegenerateCode(member)}
                      title="Generate new access code and revoke old sessions"
                      className="min-h-[36px] px-2.5 rounded-lg border border-white/12 bg-white/[0.03] hover:bg-white/[0.08] text-xs font-medium text-neutral-200 inline-flex items-center gap-1 transition-colors"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-violet-300" />
                      <span>New Code</span>
                    </button>

                    {member.liveDeviceBound && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setConfirmAction({
                            title: 'Reset locked device?',
                            body: `${member.name} will be signed out of ${member.liveDeviceLabel || 'their current device'} and can activate their code on a new device.`,
                            confirmLabel: 'Reset Device',
                            onConfirm: () => handleResetDevice(member),
                          })
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-white/12 bg-white/[0.03] hover:bg-white/[0.08] text-xs font-medium text-neutral-200 inline-flex items-center gap-1 transition-colors"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-cyan-300" />
                        <span>Reset Device</span>
                      </button>
                    )}

                    {isBlocked ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSetStatus(member, 'active')}
                        className="min-h-[36px] px-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-medium text-emerald-300 inline-flex items-center gap-1 transition-colors"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Unblock</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          setConfirmAction({
                            title: `Block ${member.name}?`,
                            body: 'Their active session will stop working immediately and they will not be able to stream songs.',
                            confirmLabel: 'Block Member',
                            danger: true,
                            onConfirm: () => handleSetStatus(member, 'blocked'),
                          })
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-red-500/25 bg-red-500/[0.07] hover:bg-red-500/15 text-xs font-medium text-red-300 inline-flex items-center gap-1 transition-colors"
                      >
                        <ShieldBan className="w-3.5 h-3.5" />
                        <span>Block</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Remove ${member.name}`}
                      onClick={() =>
                        setConfirmAction({
                          title: `Remove ${member.name}?`,
                          body: 'This permanently removes their membership and revokes access.',
                          confirmLabel: 'Remove',
                          danger: true,
                          onConfirm: () => handleDeleteMember(member),
                        })
                      }
                      className="min-h-[36px] w-9 rounded-lg border border-white/10 text-neutral-400 hover:text-red-300 hover:border-red-500/30 inline-flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add Member Manually Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0D1017] border border-white/12 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-white">Add Private Member</h4>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="w-8 h-8 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-neutral-400">
              Creates an approved member, generates a unique 1-device code, and emails it automatically if Gmail SMTP is set.
            </p>
            <form onSubmit={handleManualAdd} className="space-y-3">
              <div>
                <label className="block text-xs text-neutral-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  placeholder="Friend's name"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-300 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={addEmail}
                  onChange={(e) => setAddEmail(e.target.value)}
                  placeholder="friend@gmail.com"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-white/12 text-sm text-white focus:outline-none focus:border-violet-500"
                />
              </div>
              <div>
                <label className="block text-xs text-neutral-300 mb-1">Phone (Optional)</label>
                <input
                  type="tel"
                  value={addPhone}
                  onChange={(e) => setAddPhone(e.target.value)}
                  placeholder="+91 ..."
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black border border-white/12 text-sm text-white font-mono focus:outline-none focus:border-violet-500"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="min-h-[40px] px-4 rounded-xl border border-white/12 text-xs font-medium text-neutral-300 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isAdding}
                  className="min-h-[40px] px-4 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-xs font-semibold text-white"
                >
                  {isAdding ? 'Creating...' : 'Approve & Send Code'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* One-Time Manual Access Code Modal */}
      {manualCodeModal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#0D1017] border border-white/12 p-6 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-base font-bold text-white">One-Time Access Code</h4>
                <p className="text-xs text-neutral-400 mt-0.5">
                  For {manualCodeModal.name} ({manualCodeModal.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualCodeModal(null)}
                className="w-8 h-8 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-black border border-white/15 text-center space-y-1">
              <div className="text-[10px] uppercase tracking-[0.16em] text-neutral-500">
                Access Code · Shown Once
              </div>
              <div className="font-mono text-2xl font-bold tracking-[0.12em] text-white tabular-nums select-all">
                {manualCodeModal.code}
              </div>
            </div>

            <p className="text-xs text-amber-200/90 leading-relaxed">
              {manualCodeModal.reason}
            </p>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={handleCopyCode}
                className="min-h-[42px] px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy Code'}</span>
              </button>
              <button
                type="button"
                onClick={() => setManualCodeModal(null)}
                className="min-h-[42px] px-4 rounded-xl border border-white/12 text-neutral-300 hover:text-white text-xs font-medium"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#0D1017] border border-white/12 p-6 space-y-4">
            <div>
              <h4 className="text-base font-bold text-white">{confirmAction.title}</h4>
              <p className="text-xs text-neutral-400 mt-1.5 leading-relaxed">
                {confirmAction.body}
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[38px] px-4 rounded-xl border border-white/12 text-xs font-medium text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmAction.onConfirm;
                  setConfirmAction(null);
                  await fn();
                }}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white ${
                  confirmAction.danger
                    ? 'bg-red-600 hover:bg-red-500'
                    : 'bg-violet-600 hover:bg-violet-500'
                }`}
              >
                {confirmAction.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
