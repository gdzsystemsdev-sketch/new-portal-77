/* Shared "Payout Method & Details" form — the exact component used by the
   Model settings Payout page, reused by Team Settings so both match 1:1.
   Loads/saves a PayoutMethodConfig for any owner id (model or team member)
   via the local snapshot KV store. */

import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import PayoutMethodDetails, { PayoutStatusBadge } from '@/components/payouts/PayoutMethodDetails';
import {
  CRYPTO_ASSETS,
  CRYPTO_NETWORKS,
  EMPTY_PAYOUT_METHOD_CONFIG,
  PAYOUT_METHOD_KEYS,
  PAYOUT_METHOD_LABELS,
  REVOLUT_WISE_PROVIDERS,
  TRANSFER_RAILS,
  isConfigured,
  loadPayoutMethodConfig,
  missingFields,
  savePayoutMethodConfig,
  type PayoutMethodConfig,
  type PayoutMethodKey,
} from '@/lib/payoutMethod';

const ACCENT = '#FF1493';

function GroupCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
      <h3 className="text-xs font-bold uppercase tracking-wide text-[#888888]">{title}</h3>
      {children}
    </section>
  );
}

function SelectField({ label, value, onChange, options, placeholder, error }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  placeholder: string;
  error?: boolean;
}) {
  return (
    <label className="mt-4 block text-sm font-semibold text-white">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`mt-2 min-h-[50px] w-full rounded-xl border border-white/10 bg-[#111111] px-3 text-base font-normal outline-none focus:border-[#FF1493] ${value === '' ? 'text-[#555555]' : 'text-white'}${error ? ' border-red-400/60' : ''}`}
      >
        <option value="" disabled>{placeholder}</option>
        {options.map((option) => (
          <option key={option} value={option} className="bg-[#111111] text-white">{option}</option>
        ))}
      </select>
    </label>
  );
}

function MethodFields({ config, update, showErrors }: {
  config: PayoutMethodConfig;
  update: (patch: Partial<PayoutMethodConfig>) => void;
  showErrors: boolean;
}) {
  const missing = showErrors ? missingFields(config) : [];
  const errorClass = (label: string) => (showErrors && missing.includes(label) ? ' border-red-400/60' : '');
  const inputClass = (label: string) =>
    `mt-2 min-h-[50px] w-full rounded-xl border border-white/10 bg-[#111111] px-3 text-base font-normal text-white outline-none placeholder:text-[#555555] focus:border-[#FF1493]${errorClass(label)}`;

  const labeled = (label: string, node: React.ReactNode) => (
    <label className="mt-4 block text-sm font-semibold text-white">{label}{node}</label>
  );

  switch (config.method) {
    case 'bank':
      return <>
        {labeled('Account Holder Name *', <input value={config.accountHolderName} onChange={(e) => update({ accountHolderName: e.target.value })} placeholder="Name on the account" className={inputClass('Account holder name')} />)}
        {labeled('IBAN / Account Number *', <input value={config.ibanOrAccountNumber} onChange={(e) => update({ ibanOrAccountNumber: e.target.value })} placeholder="IBAN or account number" className={inputClass('IBAN / account number')} />)}
        {labeled('BIC / SWIFT *', <input value={config.bicSwift} onChange={(e) => update({ bicSwift: e.target.value })} placeholder="Example: DEUTDEFF" className={inputClass('BIC / SWIFT')} />)}
        {labeled('Bank Name *', <input value={config.bankName} onChange={(e) => update({ bankName: e.target.value })} placeholder="Your bank's name" className={inputClass('Bank name')} />)}
        {labeled('Bank Country *', <input value={config.bankCountry} onChange={(e) => update({ bankCountry: e.target.value })} placeholder="Country the bank is in" className={inputClass('Bank country')} />)}
        {labeled('Routing / Sort Code (optional — US/UK)', <input value={config.routingOrSortCode} onChange={(e) => update({ routingOrSortCode: e.target.value })} placeholder="ABA routing or UK sort code" className={inputClass('Routing / sort code')} />)}
        {labeled('Currency *', <input value={config.currency} onChange={(e) => update({ currency: e.target.value })} placeholder="EUR, USD, GBP…" className={inputClass('Currency')} />)}
        {labeled('Reference Note (optional)', <input value={config.referenceNote} onChange={(e) => update({ referenceNote: e.target.value })} placeholder="Reference for the transfer" className={inputClass('Reference note')} />)}
      </>;
    case 'crypto':
      return <>
        <SelectField label="Asset (USDT or USDC only) *" value={config.asset} onChange={(asset) => update({ asset })} options={CRYPTO_ASSETS} placeholder="Select USDT or USDC" error={errorClass('Asset (USDT or USDC)') !== ''} />
        <SelectField label="Network *" value={config.network} onChange={(network) => update({ network })} options={CRYPTO_NETWORKS} placeholder="Select the network" error={errorClass('Network') !== ''} />
        {labeled('Wallet Address *', <input value={config.walletAddress} onChange={(e) => update({ walletAddress: e.target.value })} placeholder="Deposit address" className={inputClass('Wallet address')} />)}
        {labeled('Memo / Tag (optional)', <input value={config.memoOrTag} onChange={(e) => update({ memoOrTag: e.target.value })} placeholder="Memo / destination tag" className={inputClass('Memo / tag')} />)}
        <p className="mt-1 text-xs leading-snug text-[#666666]">Required for exchange deposit addresses</p>
        <button type="button" onClick={() => update({ bridgeConfirmed: !config.bridgeConfirmed })} className={`mt-4 flex min-h-[52px] w-full items-start gap-3 rounded-xl border p-4 text-left ${config.bridgeConfirmed ? 'border-[#FF1493]/60 bg-[#FF1493]/10' : showErrors && missing.includes('Network-match confirmation') ? 'border-red-400/60 bg-[#111111]' : 'border-white/10 bg-[#111111]'}`}>
          <span className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${config.bridgeConfirmed ? 'border-[#FF1493] bg-[#FF1493] text-black' : 'border-white/25'}`}>{config.bridgeConfirmed && <Check size={13} />}</span>
          <span className="text-sm font-semibold leading-snug text-white">Exact network match only — no cross-chain or bridge sends</span>
        </button>
        {labeled('Backup Note (optional)', <input value={config.backupNote} onChange={(e) => update({ backupNote: e.target.value })} placeholder="Anything the agency should know" className={inputClass('Backup note')} />)}
      </>;
    case 'revolut_wise':
      return <>
        <SelectField label="Provider *" value={config.provider} onChange={(provider) => update({ provider })} options={REVOLUT_WISE_PROVIDERS} placeholder="Select a provider" error={errorClass('Provider') !== ''} />
        {labeled('Account Holder Name *', <input value={config.accountHolderName} onChange={(e) => update({ accountHolderName: e.target.value })} placeholder="Name on the account" className={inputClass('Account holder name')} />)}
        {labeled('Revtag or Wise Email/ID *', <input value={config.handleOrEmail} onChange={(e) => update({ handleOrEmail: e.target.value })} placeholder="@revtag or Wise email/ID" className={inputClass('Handle / email')} />)}
        {labeled('IBAN (needed for EEA / SEPA transfers)', <input value={config.iban} onChange={(e) => update({ iban: e.target.value })} placeholder="IBAN for EEA transfers" className={inputClass('IBAN')} />)}
        {labeled('BIC / SWIFT (optional)', <input value={config.bicSwift} onChange={(e) => update({ bicSwift: e.target.value })} placeholder="BIC / SWIFT" className={inputClass('BIC / SWIFT')} />)}
        {labeled('Currency *', <input value={config.currency} onChange={(e) => update({ currency: e.target.value })} placeholder="EUR, USD, GBP…" className={inputClass('Currency')} />)}
        <SelectField label="Transfer Rail *" value={config.transferRail} onChange={(transferRail) => update({ transferRail })} options={TRANSFER_RAILS} placeholder="Select a rail" error={errorClass('Transfer rail') !== ''} />
      </>;
    case 'paypal':
      return <>
        {labeled('Account Holder Name *', <input value={config.accountHolderName} onChange={(e) => update({ accountHolderName: e.target.value })} placeholder="Name on the account" className={inputClass('Account holder name')} />)}
        {labeled('PayPal Email *', <input value={config.paypalEmail} onChange={(e) => update({ paypalEmail: e.target.value })} placeholder="Email on the PayPal account" className={inputClass('PayPal email')} />)}
        {labeled('PayPal.me Handle (optional)', <input value={config.paypalMeHandle} onChange={(e) => update({ paypalMeHandle: e.target.value })} placeholder="@paypal.me/yourhandle" className={inputClass('PayPal.me handle')} />)}
        {labeled('Country *', <input value={config.country} onChange={(e) => update({ country: e.target.value })} placeholder="Your country" className={inputClass('Country')} />)}
        {labeled('Currency *', <input value={config.currency} onChange={(e) => update({ currency: e.target.value })} placeholder="EUR, USD, GBP…" className={inputClass('Currency')} />)}
        {labeled('Payment Note (optional)', <input value={config.paymentNote} onChange={(e) => update({ paymentNote: e.target.value })} placeholder="Friends & Family vs Goods & Services" className={inputClass('Payment note')} />)}
      </>;
    case 'other':
      return <>
        {labeled('Provider / App Name *', <input value={config.providerName} onChange={(e) => update({ providerName: e.target.value })} placeholder="Example: Wise, Venmo, Pix" className={inputClass('Provider / app name')} />)}
        {labeled('Account Holder Name *', <input value={config.accountHolderName} onChange={(e) => update({ accountHolderName: e.target.value })} placeholder="Name on the account" className={inputClass('Account holder name')} />)}
        {labeled('Identifier (handle, tag, phone or email) *', <input value={config.identifier} onChange={(e) => update({ identifier: e.target.value })} placeholder="How you receive payments" className={inputClass('Handle, tag, phone or email')} />)}
        {labeled('Account / Routing (optional)', <input value={config.accountOrRouting} onChange={(e) => update({ accountOrRouting: e.target.value })} placeholder="Account or routing number" className={inputClass('Account / routing')} />)}
        {labeled('Currency *', <input value={config.currency} onChange={(e) => update({ currency: e.target.value })} placeholder="EUR, USD, GBP…" className={inputClass('Currency')} />)}
        {labeled('Notes (optional)', <input value={config.notes} onChange={(e) => update({ notes: e.target.value })} placeholder="Anything else about this app" className={inputClass('Notes')} />)}
      </>;
    default:
      return null;
  }
}

export default function PayoutMethodForm({ ownerId, saveLabel = 'Save Payout Details' }: {
  ownerId: string;
  saveLabel?: string;
}) {
  const [config, setConfig] = useState<PayoutMethodConfig>(EMPTY_PAYOUT_METHOD_CONFIG);
  const [showErrors, setShowErrors] = useState(false);
  const [saved, setSaved] = useState(false);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    setConfig(loadPayoutMethodConfig(ownerId));
    setShowErrors(false);
    setSaved(false);
  }, [ownerId]);

  const update = (patch: Partial<PayoutMethodConfig>) => {
    setConfig((current) => ({ ...current, ...patch }));
    setSaved(false);
  };

  const missing = missingFields(config);
  const canSave = config.method !== '' && missing.length === 0;
  const configured = isConfigured(config);

  const save = () => {
    if (config.method === '') return;
    if (!canSave) { setShowErrors(true); return; }
    setStorageError(!savePayoutMethodConfig(ownerId, config));
    setSaved(true);
  };

  return (
    <div className="space-y-5">
      {storageError && (
        <p className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          Storage may be full. Your payout details could not be saved.
        </p>
      )}

      <GroupCard title="Status">
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <PayoutStatusBadge config={config} />
          <span className="text-sm text-[#888888]">
            {configured ? 'Ready for payouts' : config.method === '' ? 'Pick a payout method to begin' : 'Complete every required field'}
          </span>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {PAYOUT_METHOD_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => update({ method: key as PayoutMethodKey })}
              className={`min-h-[48px] rounded-xl border px-4 text-left text-sm font-semibold transition-colors ${config.method === key ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]' : 'border-white/10 bg-[#111111] text-[#888888] hover:text-white'}`}
            >
              {PAYOUT_METHOD_LABELS[key]}
            </button>
          ))}
        </div>
      </GroupCard>

      {config.method !== '' && (
        <GroupCard title={PAYOUT_METHOD_LABELS[config.method] + ' Details'}>
          <MethodFields config={config} update={update} showErrors={showErrors} />
        </GroupCard>
      )}

      {showErrors && missing.length > 0 && (
        <p className="text-sm font-semibold text-red-300">Still needed: {missing.join(', ')}</p>
      )}

      <button
        type="button"
        onClick={save}
        disabled={config.method === ''}
        className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-opacity hover:opacity-90 disabled:opacity-40"
        style={{ backgroundColor: ACCENT, color: '#FFFFFF' }}
      >
        {saveLabel}
      </button>
      {saved && (
        <p className="flex items-center justify-center gap-2 text-sm font-semibold" style={{ color: ACCENT }}>
          <Check size={15} /> Payout details saved
        </p>
      )}

      {configured && (
        <GroupCard title="Saved Details (what the agency sees)">
          <div className="mt-3"><PayoutMethodDetails config={config} showMeta={false} /></div>
        </GroupCard>
      )}
    </div>
  );
}
