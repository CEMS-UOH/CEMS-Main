'use client';

// Opens under a user's row: edit name, email and contact details, or set a new password
// (for someone locked out). PATCH /api/admin/users/:id and POST /api/admin/users/:id/password.
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PublicUser } from '@/lib/api';
import Button from '@/components/Button';
import FormMessage from '@/components/FormMessage';
import { TextField } from '@/components/FormField';
import { useDashboardError } from '../../_dashboard/lib/useDashboardError';
import { setUserPassword, updateUser } from '../_lib/admin-api';

type Props = {
  user: PublicUser;
  onClose: () => void;
  /** After a change: the success text to show, and whether the list should reload. */
  onDone: (message: string) => void;
};

export default function UserEditPanel({ user, onClose, onDone }: Props) {
  const t = useTranslations('Admin.userEdit');
  const tCommon = useTranslations('Dashboard');
  const errorMessage = useDashboardError();
  const [fullName, setFullName] = useState(user.fullName);
  const [email, setEmail] = useState(user.email);
  const [phone, setPhone] = useState(user.phone ?? '');
  const [organization, setOrganization] = useState(user.organization ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'details' | 'password' | null>(null);

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const changes = {
      ...(fullName.trim() !== user.fullName ? { fullName: fullName.trim() } : {}),
      ...(email.trim().toLowerCase() !== user.email ? { email: email.trim() } : {}),
      ...(phone.trim() !== (user.phone ?? '') ? { phone: phone.trim() || null } : {}),
      ...(organization.trim() !== (user.organization ?? '') ? { organization: organization.trim() || null } : {}),
    };
    if (Object.keys(changes).length === 0) return onClose();
    setBusy('details');
    const result = await updateUser(user.id, changes);
    setBusy(null);
    if (!result.ok) return setError(errorMessage(result.code));
    onDone(t('saved', { name: result.data.user.fullName }));
  }

  async function savePassword() {
    setError(null);
    if (password.length < 8) return setError(t('passwordShort'));
    setBusy('password');
    const result = await setUserPassword(user.id, password);
    setBusy(null);
    if (!result.ok) return setError(errorMessage(result.code));
    setPassword('');
    onDone(t('passwordSet', { name: user.fullName }));
  }

  return (
    <div className="animate-fade-in border-t border-border bg-background px-5 py-5 sm:px-6">
      <form onSubmit={saveDetails} noValidate className="flex flex-col gap-4 text-start">
        <h3 className="type-h3 text-text">{t('title', { name: user.fullName })}</h3>
        {error ? <FormMessage kind="error">{error}</FormMessage> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField id={`name-${user.id}`} label={t('name')} value={fullName} onChange={setFullName} maxLength={120} disabled={busy !== null} />
          <TextField id={`email-${user.id}`} label={t('email')} type="email" ltrValue value={email} onChange={setEmail} disabled={busy !== null} />
          <TextField id={`phone-${user.id}`} label={t('phone')} type="tel" ltrValue value={phone} onChange={setPhone} disabled={busy !== null} />
          <TextField
            id={`org-${user.id}`}
            label={t('organization')}
            value={organization}
            onChange={setOrganization}
            maxLength={120}
            disabled={busy !== null}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" size="sm" loading={busy === 'details'} disabled={busy !== null}>
            {busy === 'details' ? tCommon('saving') : t('save')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={busy !== null}>
            {tCommon('cancel')}
          </Button>
        </div>

        {/* A new password for someone who cannot sign in. Their other sessions stay valid. */}
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-text">{t('passwordTitle')}</span>
            <span className="text-xs text-text-muted">{t('passwordHint')}</span>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="w-full max-w-xs">
              <TextField
                id={`password-${user.id}`}
                label={t('newPassword')}
                type="password"
                autoComplete="new-password"
                ltrValue
                value={password}
                onChange={setPassword}
                disabled={busy !== null}
              />
            </div>
            <Button type="button" size="sm" variant="secondary" loading={busy === 'password'} disabled={busy !== null} onClick={savePassword}>
              {busy === 'password' ? tCommon('saving') : t('setPassword')}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
