import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { useHydrated } from '@/hooks/use-hydrated';
import {
  type CurrencyCode,
  DEFAULT_CURRENCY,
  deviceCurrency,
  formatMoney,
  formatMoneyCompact,
  fromUsd,
  getCurrency,
  isCurrencyCode,
  toUsd,
} from '@/lib/currency';

/**
 * The viewer's display currency. It belongs to the device, not the trip:
 * a friend in Tokyo and a friend in London open the same link and each read
 * prices in their own money. Defaults to the device's region; a choice made
 * in the currency sheet is remembered.
 */

const STORAGE_KEY = 'gotogether/currency/v1';

type CurrencyContextValue = {
  /** The user's explicit choice, or null to follow the device region. */
  choice: CurrencyCode | null;
  setChoice: (code: CurrencyCode) => void;
};

const CurrencyContext = createContext<CurrencyContextValue | null>(null);

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState<CurrencyCode | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (isCurrencyCode(stored)) setChoiceState((early) => early ?? stored);
      })
      .catch(() => {});
  }, []);

  const setChoice = useCallback((code: CurrencyCode) => {
    if (!isCurrencyCode(code)) return;
    setChoiceState(code);
    AsyncStorage.setItem(STORAGE_KEY, code).catch(() => {});
  }, []);

  const value = useMemo(() => ({ choice, setChoice }), [choice, setChoice]);
  return <CurrencyContext.Provider value={value}>{children}</CurrencyContext.Provider>;
}

/**
 * Money formatting in the viewer's currency. Amounts going in and out are
 * always USD; only the printed string changes.
 */
export function useMoney() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) throw new Error('useMoney must be used inside <CurrencyProvider>');
  // The static web export renders in USD; the device region applies once
  // hydrated, so the first paint and the server HTML always agree.
  const hydrated = useHydrated();
  const code = ctx.choice ?? (hydrated ? deviceCurrency() : DEFAULT_CURRENCY);
  const { setChoice } = ctx;

  return useMemo(
    () => ({
      code,
      currency: getCurrency(code),
      setCurrency: setChoice,
      money: (usd: number) => formatMoney(usd, code),
      moneyCompact: (usd: number) => formatMoneyCompact(usd, code),
      /** A USD amount in the display currency, unrounded (for inputs). */
      fromUsd: (usd: number) => fromUsd(usd, code),
      /** An amount typed in the display currency, back to USD. */
      toUsd: (amount: number) => toUsd(amount, code),
    }),
    [code, setChoice],
  );
}
