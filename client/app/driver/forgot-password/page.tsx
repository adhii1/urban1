import Link from 'next/link';
import { ArrowLeft, KeyRound } from 'lucide-react';

export default function Page() {
  return <main className="flex min-h-screen items-center justify-center bg-slate-950 p-5 text-white">
    <section className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-7">
      <Link href="/driver/login" className="mb-5 inline-flex items-center gap-2 text-sm text-emerald-400"><ArrowLeft size={16} /> Back to sign in</Link>
      <h1 className="flex items-center gap-2 text-xl font-bold"><KeyRound size={20} /> Reset your password</h1>
      <p className="mt-3 text-sm leading-6 text-slate-300">Driver accounts are managed by your fleet administrator. Ask them to reset your password in the Drivers page, then sign in with the new credentials they give you.</p>
    </section>
  </main>;
}
