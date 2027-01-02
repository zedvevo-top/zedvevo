import React, { useEffect, useMemo, useState } from 'react';
import { Globe, CheckCircle2 } from 'lucide-react';
import {
  AFRICAN_AND_GLOBAL_COUNTRIES,
  CountryCurrencyInfo,
  ZAMBIA_COUNTRY,
  detectCountryByPhone,
  detectZambianMobileNetwork,
  ensureCountryCode,
  fetchDetectedCountryInfo,
  findCountryInfo,
  splitPhoneIntoCountryAndLocal,
} from '../utils/africanCountries';

export type DetectedMobileNetwork = 'MTN Mobile Money' | 'Airtel Money' | 'Zamtel Money';

interface MobileMoneyPhoneInputProps {
  value: string;
  onChange: (fullNumberWithCountryCode: string) => void;
  countryCode?: string;
  onCountryChange?: (country: CountryCurrencyInfo) => void;
  onNetworkDetected?: (network: DetectedMobileNetwork) => void;
  required?: boolean;
  disabled?: boolean;
  label?: string;
  placeholder?: string;
  autoDetectCountry?: boolean;
  showHelper?: boolean;
  className?: string;
  inputClassName?: string;
}

export const MobileMoneyPhoneInput: React.FC<MobileMoneyPhoneInputProps> = ({
  value,
  onChange,
  countryCode,
  onCountryChange,
  onNetworkDetected,
  required = true,
  disabled = false,
  label,
  placeholder,
  autoDetectCountry = true,
  showHelper = true,
  className = '',
  inputClassName = '',
}) => {
  const [internalCountryCode, setInternalCountryCode] = useState<string>(countryCode || ZAMBIA_COUNTRY.code);
  const [autoDetected, setAutoDetected] = useState(false);
  const [draftIntl, setDraftIntl] = useState<string | null>(null);

  // Sync controlled countryCode prop when provided
  useEffect(() => {
    if (countryCode && countryCode !== internalCountryCode) {
      setInternalCountryCode(countryCode);
    }
  }, [countryCode]);

  // Auto-detect visitor country on mount when no explicit country was chosen
  useEffect(() => {
    if (!autoDetectCountry || countryCode) return;
    let active = true;
    void fetchDetectedCountryInfo().then((detected) => {
      if (!active || !detected) return;
      if (value && detectCountryByPhone(value)) return;
      setInternalCountryCode(detected.code);
      onCountryChange?.(detected);
    });
    return () => {
      active = false;
    };
  }, [autoDetectCountry, countryCode]);

  const activeCountry = useMemo(() => {
    const info = findCountryInfo(countryCode || internalCountryCode);
    return info.dialCode && info.dialCode !== '+' ? info : ZAMBIA_COUNTRY;
  }, [countryCode, internalCountryCode]);

  const displayText = useMemo(() => {
    if (draftIntl !== null) return draftIntl;
    if (!value) return '';
    return splitPhoneIntoCountryAndLocal(value, activeCountry).localDigits;
  }, [draftIntl, value, activeCountry]);

  const selectableCountries = useMemo(
    () => AFRICAN_AND_GLOBAL_COUNTRIES.filter((c) => c.dialCode && c.dialCode !== '+'),
    []
  );

  const detectedNet = useMemo(() => {
    if (activeCountry.code !== 'ZM') return null;
    return detectZambianMobileNetwork(value);
  }, [activeCountry.code, value]);

  const handleCountrySelect = (nextCode: string) => {
    const nextCountry = findCountryInfo(nextCode);
    setInternalCountryCode(nextCountry.code);
    setAutoDetected(false);
    setDraftIntl(null);
    onCountryChange?.(nextCountry);
    if (value) {
      const { localDigits } = splitPhoneIntoCountryAndLocal(value, activeCountry);
      const next = ensureCountryCode(localDigits, nextCountry);
      onChange(next.formatted);
    }
  };

  const handleNumberInput = (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      setDraftIntl(null);
      setAutoDetected(false);
      onChange('');
      return;
    }

    const compact = trimmed.replace(/[\s\-().]/g, '');
    const isPartialIntl =
      (compact.startsWith('+') && compact.length < 5) ||
      (compact.startsWith('00') && compact.length < 6);

    const matchedCountry = detectCountryByPhone(trimmed);
    if (isPartialIntl && !matchedCountry) {
      setDraftIntl(trimmed);
      return;
    }

    setDraftIntl(null);
    const effectiveCountry = matchedCountry || activeCountry;

    if (matchedCountry && matchedCountry.code !== activeCountry.code) {
      setInternalCountryCode(matchedCountry.code);
      setAutoDetected(true);
      onCountryChange?.(matchedCountry);
    } else if (matchedCountry) {
      setAutoDetected(true);
    }

    const ensured = ensureCountryCode(trimmed, effectiveCountry);
    onChange(ensured.formatted);

    if (effectiveCountry.code === 'ZM') {
      const net = detectZambianMobileNetwork(ensured.formatted);
      if (net) onNetworkDetected?.(net);
    }
  };

  const handleBlur = () => {
    if (draftIntl !== null) {
      const ensured = ensureCountryCode(draftIntl, activeCountry);
      setDraftIntl(null);
      onChange(ensured.formatted);
      return;
    }
    if (!value.trim()) return;
    const ensured = ensureCountryCode(value, activeCountry);
    if (ensured.formatted && ensured.formatted !== value) {
      onChange(ensured.formatted);
    }
  };

  const examplePlaceholder =
    placeholder || (activeCountry.code === 'ZM' ? '977123456' : '712345678');

  return (
    <div className={className}>
      {label && (
        <label className="block text-xs font-bold text-zinc-200 mb-1.5">
          {label}
        </label>
      )}
      <div
        className={`flex items-stretch rounded-xl bg-[#151520] border border-white/15 focus-within:border-[#C8F900] transition-colors overflow-hidden ${
          disabled ? 'opacity-60 pointer-events-none' : ''
        }`}
      >
        <div className="relative flex items-center gap-1.5 bg-[#0F0F18] hover:bg-white/5 border-r border-white/15 px-3 shrink-0 transition-colors">
          <Globe className="w-3.5 h-3.5 text-[#C8F900] shrink-0" />
          <span className="text-xs font-extrabold text-white tabular-nums whitespace-nowrap">
            {activeCountry.code} {activeCountry.dialCode}
          </span>
          <span className="text-[10px] text-zinc-400">▾</span>
          <select
            aria-label="Country dial code"
            value={activeCountry.code}
            onChange={(e) => handleCountrySelect(e.target.value)}
            disabled={disabled}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          >
            {selectableCountries.map((c) => (
              <option key={c.code} value={c.code} className="bg-[#151520] text-white">
                {c.code} {c.dialCode} — {c.name}
              </option>
            ))}
          </select>
        </div>
        <input
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          required={required}
          disabled={disabled}
          value={displayText}
          onChange={(e) => handleNumberInput(e.target.value)}
          onBlur={handleBlur}
          placeholder={examplePlaceholder}
          className={`flex-1 min-w-0 bg-transparent px-3 py-2.5 text-sm font-semibold text-white placeholder:text-zinc-500 focus:outline-none ${inputClassName}`}
        />
      </div>
      {showHelper && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 text-zinc-400 font-semibold">
            {value ? (
              <>
                <CheckCircle2 className="w-3 h-3 text-[#C8F900] shrink-0" />
                <span>
                  Country code: <span className="text-white font-mono">{activeCountry.dialCode}</span> ({activeCountry.name})
                  {autoDetected ? ' · auto-detected' : ''}
                  {' · '}
                  <span className="text-[#C8F900] font-mono">{value}</span>
                </span>
              </>
            ) : (
              <span>
                Prefix <span className="text-zinc-200 font-mono">{activeCountry.dialCode}</span> ({activeCountry.name}) applied automatically — or paste with any +country code.
              </span>
            )}
          </span>
          {detectedNet && (
            <span className="text-[#C8F900] font-bold">
              {detectedNet}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
