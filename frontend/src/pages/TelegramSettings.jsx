import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { fmtDateTime } from '../lib/shape.js';
import {
  buildTelegramUpdate, mergeTelegramChannel, nextTelegramChannel,
  normalizeTelegramChannel, telegramDeepLink, telegramFromChannelsResponse,
} from '../lib/telegram.js';
import { SubmitFeedback, btnCls, btnGhostCls, inputCls } from '../components/ui.jsx';
import { IconCheck, IconCopy, IconSend } from '../components/icons.jsx';
import {
  AmberAlert, StatusChip, Switch, groupCapCls, rowMetaCls, rowNameCls,
  setGroupCls, setIconCls, setRowCls,
} from './ShopLayout.jsx';

const freeBadgeCls =
  'rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-extrabold text-success';
const planBadgeCls =
  'rounded-full bg-warning-soft px-2.5 py-1 text-[11px] font-extrabold text-warning';

/** One labelled switch row (same row pattern as Preferences). */
function ToggleRow({ label, meta, badge, checked, disabled, onChange }) {
  return (
    <div className={setRowCls}>
      <span className="min-w-0 flex-1">
        <span className={`flex flex-wrap items-center gap-2 ${rowNameCls} whitespace-normal`}>
          {label}
          {badge}
        </span>
        <span className={`block ${rowMetaCls} whitespace-normal`}>{meta}</span>
      </span>
      <Switch checked={checked} disabled={disabled} label={label} onChange={onChange} />
    </div>
  );
}

/** Read-only link/code field with copy (+ open, for real links). */
function LinkField({ value, label, isLink, copied, onCopy }) {
  const { t } = useI18n();
  return (
    <div className="mt-3">
      <input className={`${inputCls} bg-surface-2/70 text-sm`} value={value} readOnly
        aria-label={label} onFocus={(e) => e.target.select()} />
      <div className="mt-2.5 flex flex-wrap gap-2.5">
        <button type="button" className={btnGhostCls} onClick={() => onCopy(value)}>
          {copied ? <IconCheck className="h-4 w-4" /> : <IconCopy className="h-4 w-4" />}
          {copied ? t('ကူးပြီးပြီ') : isLink ? t('လင့်ခ် ကူးမယ်') : t('Code ကူးမယ်')}
        </button>
        {isLink && (
          <a className={btnGhostCls} href={value} target="_blank" rel="noreferrer">
            {t('လင့်ခ် ဖွင့်မယ်')}
          </a>
        )}
      </div>
    </div>
  );
}

/**
 * Telegram section view (pure: data + callbacks in, markup out).
 * Notifications are free; auto-reply is a Basic/Pro feature and its
 * switch is the kill switch — off means no auto-reply is ever sent.
 * The customer code/link and owner-connect actions are owner-only
 * (the API only returns deepLinkCode to the owner).
 */
export function TelegramSettingsView({
  channel, telegram, isOwner, controlsDisabled, loading, loadError,
  error, done, ownerLink, copiedKey,
  onToggle, onRotate, onOwnerLink, onCopy, onRetry,
}) {
  const { t, lang } = useI18n();
  const current = normalizeTelegramChannel(channel);
  const enabled = current.status === 'enabled';
  const botUsername = telegram?.botUsername || null;
  const customerLink = telegramDeepLink(botUsername, current.deepLinkCode);
  const ownerDeepLink = typeof ownerLink?.deepLink === 'string'
    && /^https:\/\/t\.me\//.test(ownerLink.deepLink) ? ownerLink.deepLink : null;

  return (
    <div className="contents">
      <p className={groupCapCls}>{t('ဆက်သွယ်ရေး')}</p>
      <section className={setGroupCls}>
        <div className={setRowCls}>
          <span className={setIconCls}><IconSend className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className={`flex flex-wrap items-center gap-2 ${rowNameCls}`}>
              Telegram
              <span className={freeBadgeCls}>{t('အခမဲ့ (FREE)')}</span>
            </span>
            <span className={`block ${rowMetaCls} whitespace-normal`}>
              {t('အော်ဒါ အသိပေးချက်များ အခမဲ့ ပို့နိုင်ပါတယ်')}
              {botUsername
                ? ` · @${botUsername}`
                : ` · ${t('Bot မချိတ်ဆက်ရသေးပါ')}`}
            </span>
          </span>
          {enabled
            ? <StatusChip tone="green">{t('ဖွင့်ထားတယ် (On)')}</StatusChip>
            : <StatusChip tone="grey">{t('ပိတ်ထားတယ် (Off)')}</StatusChip>}
        </div>

        {loading && (
          <p role="status" className="py-4 text-sm text-muted">{t('ခဏစောင့်ပါ…')}</p>
        )}

        {!loading && loadError && (
          <div className="py-4">
            <AmberAlert action={(
              <button type="button" className={btnGhostCls} onClick={onRetry}>
                {t('ပြန်ကြိုးစားမယ်')}
              </button>
            )}>
              <b className="font-extrabold">{t('Telegram setting ဖတ်မရပါ')}</b>
              {' — '}{loadError.message}
            </AmberAlert>
          </div>
        )}

        {!loading && !loadError && (
          <>
            <ToggleRow
              label={t('Telegram ဖွင့်မယ်')}
              meta={t('ပိတ်ထားရင် Telegram ကနေ ဘာမှ မပို့ပါ')}
              checked={enabled} disabled={controlsDisabled}
              onChange={() => onToggle('enabled')} />
            <ToggleRow
              label={t('ဝယ်သူဆီ အသိပေးချက် ပို့မယ်')}
              meta={t('အော်ဒါ အခြေအနေ ပြောင်းရင် ဝယ်သူကို အသိပေးမယ် — အခမဲ့')}
              badge={<span className={freeBadgeCls}>{t('အခမဲ့ (FREE)')}</span>}
              checked={current.settings.notificationsEnabled}
              disabled={controlsDisabled}
              onChange={() => onToggle('notificationsEnabled')} />
            <ToggleRow
              label={t('ဆိုင်ပိုင်ရှင်ဆီ အသိပေးချက် ပို့မယ်')}
              meta={t('အော်ဒါအသစ် ဝင်ရင် သင့် Telegram ကို အသိပေးမယ်')}
              checked={current.settings.ownerNotificationsEnabled}
              disabled={controlsDisabled}
              onChange={() => onToggle('ownerNotificationsEnabled')} />
            <ToggleRow
              label={t('အလိုအလျောက် ပြန်စာ (auto-reply)')}
              meta={t('ပိတ်ထားရင် auto-reply လုံးဝ မပို့ပါ — Basic / Pro plan မှာ ရပါတယ်')}
              badge={<span className={planBadgeCls}>Basic / Pro</span>}
              checked={current.settings.autoreplyEnabled}
              disabled={controlsDisabled}
              onChange={() => onToggle('autoreplyEnabled')} />

            {isOwner ? (
              <>
                <div className="border-t border-line py-4">
                  <span className={`block ${rowNameCls}`}>{t('ဝယ်သူ ချိတ်ဆက်ရန် လင့်ခ်')}</span>
                  <span className={`block ${rowMetaCls} whitespace-normal`}>
                    {t('ဒီလင့်ခ်ကို ဝယ်သူတွေကို မျှဝေပါ — နှိပ်ရင် ဆိုင်နဲ့ ချိတ်ဆက်ပြီးသား ဖြစ်မယ်')}
                  </span>
                  {customerLink ? (
                    <LinkField value={customerLink} isLink
                      label={t('ဝယ်သူ ချိတ်ဆက်ရန် လင့်ခ်')}
                      copied={copiedKey === 'customer'}
                      onCopy={(value) => onCopy(value, 'customer')} />
                  ) : current.deepLinkCode ? (
                    <>
                      <p className="mt-2 text-[12.5px] leading-[1.55] text-warning">
                        {t('Bot မသတ်မှတ်ရသေးပါ — လင့်ခ် အစား code ကိုပဲ ပြထားပါတယ်')}
                      </p>
                      <LinkField value={current.deepLinkCode} isLink={false}
                        label={t('ချိတ်ဆက်ရန် code')}
                        copied={copiedKey === 'customer'}
                        onCopy={(value) => onCopy(value, 'customer')} />
                    </>
                  ) : (
                    <p className="mt-2 text-[12.5px] leading-[1.55] text-muted">
                      {t('Code မရှိသေးပါ — Telegram ဖွင့်ပြီးမှ code ရပါမယ်')}
                    </p>
                  )}
                  <div className="mt-2.5">
                    <button type="button" className={btnGhostCls}
                      disabled={controlsDisabled} onClick={onRotate}>
                      {t('Code အသစ် ပြောင်းမယ်')}
                    </button>
                  </div>
                </div>

                <div className="border-t border-line py-4">
                  <span className={`block ${rowNameCls}`}>
                    {t('ကျွန်တော့် Telegram ချိတ်ဆက်မယ် (ဆိုင်ပိုင်ရှင်)')}
                  </span>
                  <span className={`block ${rowMetaCls} whitespace-normal`}>
                    {t('သင့် Telegram ကို ဆိုင်နဲ့ ချိတ်ဆက်ပြီး အော်ဒါအသိပေးချက်များ လက်ခံပါ')}
                  </span>
                  <div className="mt-3">
                    <button type="button" className={`${btnCls} w-full sm:w-auto`}
                      disabled={controlsDisabled} onClick={onOwnerLink}>
                      <IconSend className="h-4 w-4" />
                      {t('ကျွန်တော့် Telegram ချိတ်ဆက်မယ် (ဆိုင်ပိုင်ရှင်)')}
                    </button>
                  </div>
                  {ownerLink && (ownerDeepLink || ownerLink.ownerLinkCode) && (
                    <>
                      <p className="mt-3 text-[12.5px] leading-[1.55] text-muted">
                        {ownerDeepLink
                          ? t('ဒီလင့်ခ်ကို နှိပ်ပြီး Telegram မှာ စတင်ပါ')
                          : t('Bot မသတ်မှတ်ရသေးပါ — လင့်ခ် အစား code ကိုပဲ ပြထားပါတယ်')}
                        {ownerLink.expiresAt
                          ? ` · ${t('သက်တမ်းကုန်မည့်အချိန်')}: ${fmtDateTime(ownerLink.expiresAt, lang)}`
                          : ''}
                      </p>
                      <LinkField
                        value={ownerDeepLink || ownerLink.ownerLinkCode}
                        isLink={Boolean(ownerDeepLink)}
                        label={t('ကျွန်တော့် Telegram ချိတ်ဆက်မယ် (ဆိုင်ပိုင်ရှင်)')}
                        copied={copiedKey === 'owner'}
                        onCopy={(value) => onCopy(value, 'owner')} />
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="border-t border-line py-4 text-[12.5px] leading-[1.55] text-muted">
                {t('Telegram setting ကို ဆိုင်ပိုင်ရှင်ပဲ ပြင်လို့ရပါတယ်')}
              </p>
            )}
          </>
        )}

        {(error || done) && (
          <div className="border-t border-line py-3">
            <SubmitFeedback error={error} done={done} />
          </div>
        )}
      </section>
    </div>
  );
}

/** Container: loads channel settings, saves toggles immediately. */
export default function TelegramSettings({ shopId, isOwner, readOnly }) {
  const { t } = useI18n();
  const [channel, setChannel] = useState(() => normalizeTelegramChannel(null));
  const [telegram, setTelegram] = useState({ configured: false, botUsername: null });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [done, setDone] = useState(null);
  const [ownerLink, setOwnerLink] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const copyTimer = useRef(null);
  const controlsDisabled = !isOwner || readOnly || busy || loading || Boolean(loadError);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.get(`/shops/${shopId}/communication/channels`)
      .then((res) => {
        if (cancelled) return;
        const data = telegramFromChannelsResponse(res);
        setChannel(data.channel);
        setTelegram(data.telegram);
        setLoadError(null);
      })
      .catch((err) => { if (!cancelled) setLoadError(err); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [shopId, reloadKey]);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  async function runAction(fn, doneText) {
    setBusy(true); setError(null); setDone(null);
    try {
      const result = await fn();
      if (doneText) setDone(doneText);
      return result;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setBusy(false);
    }
  }

  // Optimistic toggle: flip now, PUT the full settings, roll back
  // to the previous channel if the save fails.
  function onToggle(key) {
    if (controlsDisabled) return;
    const previous = channel;
    const next = nextTelegramChannel(channel, key);
    setChannel(next);
    runAction(async () => {
      try {
        const res = await api.put(
          `/shops/${shopId}/communication/channels/telegram`,
          buildTelegramUpdate(next));
        if (res?.channel) setChannel((cur) => mergeTelegramChannel(cur, res.channel));
      } catch (err) {
        setChannel(previous);
        throw err;
      }
    }, t('Telegram setting သိမ်းပြီးပြီ'));
  }

  function onRotate() {
    if (controlsDisabled) return;
    if (!window.confirm(
      t('Code အသစ် ပြောင်းရင် လင့်ခ်အဟောင်း အလုပ်မလုပ်တော့ပါ။ ဆက်လုပ်မလား?'))) return;
    runAction(async () => {
      const res = await api.post(
        `/shops/${shopId}/communication/channels/telegram/rotate-code`, {});
      if (res?.channel) setChannel((cur) => mergeTelegramChannel(cur, res.channel));
      setCopiedKey(null);
    }, t('Code အသစ် ပြောင်းပြီးပြီ'));
  }

  function onOwnerLink() {
    if (controlsDisabled) return;
    runAction(async () => {
      const res = await api.post(
        `/shops/${shopId}/communication/channels/telegram/owner-link`, {});
      setOwnerLink({
        ownerLinkCode: res?.ownerLinkCode || null,
        deepLink: res?.deepLink || null,
        expiresAt: res?.expiresAt || null,
      });
      setCopiedKey(null);
    });
  }

  async function onCopy(value, key) {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      } catch {
        setError(new Error(t('ကူးမရပါ — လင့်ခ်ကို ကိုယ်တိုင် ကူးယူပါ')));
        return;
      }
    }
    setError(null);
    setCopiedKey(key);
    clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <TelegramSettingsView
      channel={channel} telegram={telegram} isOwner={isOwner}
      controlsDisabled={controlsDisabled} loading={loading}
      loadError={loadError} error={error} done={done}
      ownerLink={ownerLink} copiedKey={copiedKey}
      onToggle={onToggle} onRotate={onRotate} onOwnerLink={onOwnerLink}
      onCopy={onCopy} onRetry={() => setReloadKey((k) => k + 1)} />
  );
}
