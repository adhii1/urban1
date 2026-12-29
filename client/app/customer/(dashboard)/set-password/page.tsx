'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useCustomerStore } from '@/stores/customerStore';
import { api } from '@/lib/api/client';

const strongPassword = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export default function CustomerPasswordPage() {
  const hasCustomPassword = useCustomerStore((state) => state.hasCustomPassword);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!strongPassword.test(newPassword)) { setError('Use at least 8 characters with uppercase, lowercase, and a number.'); return; }
    if (newPassword !== confirmPassword) { setError('New passwords do not match.'); return; }
    setLoading(true);
    try {
      if (hasCustomPassword) await api.put('/auth/change-password', { oldPassword: currentPassword, newPassword });
      else await api.post('/auth/set-password', { newPassword });
      useCustomerStore.setState({ hasCustomPassword: true });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setDone(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not update your password.');
    } finally {
      setLoading(false);
    }
  };

  return <main className="customer-secondary-page password-page">
    <div className="customer-page-header"><Link href="/customer/profile" className="btn-back" aria-label="Back to profile"><ArrowLeft size={20} /></Link><h1>Password</h1></div>
    {done ? <section className="password-card password-success" role="status"><CheckCircle2 size={34} /><h2>Password updated</h2><p>You can sign in with your mobile number and new password.</p><Link href="/customer/profile">Back to Profile</Link></section> : <section className="password-card">
      <span className="password-card-icon"><LockKeyhole size={22} /></span>
      <h2>{hasCustomPassword ? 'Change your password' : 'Add a password'}</h2>
      <p>{hasCustomPassword ? 'Enter your current password and choose a new one.' : 'After adding a password, you can sign in without a one-time code.'}</p>
      <form onSubmit={handleSubmit}>
        {hasCustomPassword && <label className="password-field">Current password<input type={showPasswords ? 'text' : 'password'} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" required /></label>}
        <label className="password-field">New password<input type={showPasswords ? 'text' : 'password'} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} autoComplete="new-password" required /></label>
        <label className="password-field">Confirm new password<input type={showPasswords ? 'text' : 'password'} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" required /></label>
        <button type="button" className="password-visibility" onClick={() => setShowPasswords((visible) => !visible)} aria-pressed={showPasswords}>{showPasswords ? <EyeOff size={17} /> : <Eye size={17} />}{showPasswords ? 'Hide passwords' : 'Show passwords'}</button>
        <p className="password-rule">Use 8 or more characters, including uppercase, lowercase, and a number.</p>
        {error && <p className="password-error" role="alert">{error}</p>}
        <button type="submit" className="password-submit" disabled={loading}>{loading ? 'Saving…' : hasCustomPassword ? 'Change password' : 'Set password'}</button>
      </form>
    </section>}
  </main>;
}
