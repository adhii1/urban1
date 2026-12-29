import Link from 'next/link';

export default function CustomerBrand({ href = '/customer', compact = false }: { href?: string; compact?: boolean }) {
  return <Link href={href} className={`customer-brand ${compact ? 'customer-brand-compact' : ''}`} aria-label="Urban Commuto home">
    <span className="customer-brand-wordmark"><span>URBAN</span> <span>Commuto</span></span>
    {!compact && <span className="customer-brand-tagline">Smart Commute. Better Everyday.</span>}
  </Link>;
}
