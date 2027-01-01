import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatMinor, minorToMajorInput, parseMajorToMinor } from '../lib/money.js';
import {
  BottomSheet, Empty, Field, Loading, SubmitFeedback,
  btnCls, btnGhostCls, chipCls, inputCls, useSubmit,
} from '../components/ui.jsx';
import {
  IconBox, IconChevronDown, IconChevronUp, IconEye, IconEyeOff, IconImage,
  IconPlus, IconStar, IconTrash, IconUpload,
} from '../components/icons.jsx';
import { SoldOutBadge } from '../components/catalog-ui.jsx';
import { SetStockControl } from '../components/SetStock.jsx';
import {
  brandName, categoryEnum, categoryName, imagesFromResponse, isPublished,
  isSoldOut, isStorageNotConfiguredError, moveImage, primaryImageUrl,
  productDescription, productDisplayName, productImages, productIngredients,
  productPriceMinor, productStock, productVariants, scaledDimensions,
  uploadPayloadFromDataUrl,
} from '../lib/catalog.js';

export const MAX_PRODUCT_IMAGES = 8;

function PriceEditor({ shopId, variant, currency, readOnly, onSaved }) {
  const { t } = useI18n();
  const [value, setValue] = useState(minorToMajorInput(variant.priceMinor, currency));
  const { busy, error, done, run } = useSubmit();
  return (
    <form
      className="mt-1 flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const amountMinor = parseMajorToMinor(value, currency);
        if (amountMinor === null) { run(async () => { throw new Error(t('ဈေးနှုန်း မမှန်ပါ')); }); return; }
        run(async () => {
          await api.put(`/shops/${shopId}/variants/${variant.id}/price`, { amountMinor });
          onSaved();
        }, t('သိမ်းပြီးပြီ'));
      }}
    >
      <input className={`${inputCls} w-32`} inputMode="decimal" value={value}
        disabled={readOnly} onChange={(e) => setValue(e.target.value)} placeholder={t('ဈေးနှုန်း')} />
      <span className="text-sm text-muted">{currency}</span>
      <button className={btnGhostCls} disabled={busy || readOnly}>{t('ဈေးသတ်မှတ်')}</button>
      <SubmitFeedback error={error} done={done} />
    </form>
  );
}

/** Resize an image file on canvas (max 1200px) to WebP, JPEG fallback. */
function fileToResizedDataUrl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      try {
        const { width, height } = scaledDimensions(img.naturalWidth, img.naturalHeight, 1200);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        let dataUrl = canvas.toDataURL('image/webp', 0.85);
        if (!dataUrl.startsWith('data:image/webp')) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        }
        resolve(dataUrl);
      } catch (err) { reject(err); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
    img.src = url;
  });
}

function ImageManager({ shopId, product, readOnly, onChanged }) {
  const { t } = useI18n();
  const hasGallery = Array.isArray(product.images) || Array.isArray(product.gallery);
  const [images, setImages] = useState(() => (hasGallery ? productImages(product) : []));
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [url, setUrl] = useState('');
  const [altText, setAltText] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const { busy, error, done, run, setError } = useSubmit();
  const base = `/shops/${shopId}/products/${product.id}/images`;
  const legacyUrl = hasGallery ? null : primaryImageUrl(product);
  const atMax = images.length >= MAX_PRODUCT_IMAGES;

  async function fetchImages() {
    const data = await api.get(base);
    return imagesFromResponse(data);
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchImages()
      .then((list) => { if (!cancelled) { setImages(list); setLoadError(null); } })
      .catch((err) => { if (!cancelled) setLoadError(err); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);

  /** Re-read from the server; fall back to the local result if the
   *  list endpoint is unavailable. Also refreshes the parent list
   *  so the product thumbnail follows the primary image. */
  async function refresh(fallback) {
    try {
      setImages(await fetchImages());
      setLoadError(null);
    } catch {
      if (fallback) setImages(fallback);
    }
    onChanged();
  }

  function addByUrl(e) {
    e.preventDefault();
    let parsed;
    try { parsed = new URL(url.trim()); } catch { parsed = null; }
    if (!parsed || !['http:', 'https:'].includes(parsed.protocol)) {
      setError(new Error(t('ပုံ URL မှန်မှန် ထည့်ပါ')));
      return;
    }
    run(async () => {
      const res = await api.post(base, {
        url: parsed.toString(),
        ...(altText.trim() ? { altText: altText.trim() } : {}),
      });
      const created = imagesFromResponse(res);
      setUrl(''); setAltText('');
      await refresh(created.length
        ? [...images, ...created]
        : [...images, {
          id: null, url: parsed.toString(), altText: altText.trim(),
          isPrimary: images.length === 0, displayOrder: images.length,
        }]);
    }, t('ပုံ ထည့်ပြီးပြီ'));
  }

  function uploadFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError(new Error(t('ပုံ ဖိုင် ရွေးပါ')));
      return;
    }
    run(async () => {
      let dataUrl;
      try {
        dataUrl = await fileToResizedDataUrl(file);
      } catch {
        throw new Error(t('ပုံ ဖတ်လို့မရပါ'));
      }
      const payload = uploadPayloadFromDataUrl(dataUrl, altText.trim());
      if (!payload) throw new Error(t('ပုံ ဖတ်လို့မရပါ'));
      let res;
      try {
        res = await api.post(`${base}/upload`, payload);
      } catch (err) {
        if (isStorageNotConfiguredError(err)) {
          throw new Error(t('ပုံ upload စနစ် မသတ်မှတ်ရသေးပါ — ပုံ URL ဖြင့် ထည့်ပါ'));
        }
        throw err;
      }
      const created = imagesFromResponse(res);
      setAltText('');
      await refresh(created.length ? [...images, ...created] : [...images, {
        id: null, url: dataUrl, altText: altText.trim(),
        isPrimary: images.length === 0, displayOrder: images.length,
      }]);
    }, t('ပုံ ထည့်ပြီးပြီ'));
  }

  function setPrimary(image) {
    if (!image.id) return;
    const previous = images;
    setImages(images.map((i) => ({ ...i, isPrimary: i.id === image.id })));
    run(async () => {
      try {
        await api.patch(`${base}/${image.id}`, { isPrimary: true });
      } catch (err) {
        setImages(previous);
        throw err;
      }
      await refresh(images.map((i) => ({ ...i, isPrimary: i.id === image.id })));
    }, t('အဓိကပုံ သတ်မှတ်ပြီးပြီ'));
  }

  function reorder(index, direction) {
    const moved = moveImage(images, index, direction);
    if (moved.every((img, i) => img.id === images[i]?.id)) return;
    const previous = images;
    const oldOrder = new Map(images.map((i) => [i.id, i.displayOrder]));
    setImages(moved);
    run(async () => {
      try {
        for (const img of moved) {
          if (img.id && oldOrder.get(img.id) !== img.displayOrder) {
            // Sequential: displayOrder uniqueness is server-checked.
            // eslint-disable-next-line no-await-in-loop
            await api.patch(`${base}/${img.id}`, { displayOrder: img.displayOrder });
          }
        }
      } catch (err) {
        setImages(previous);
        throw err;
      }
      await refresh(moved);
    }, t('ပုံ အစီအစဉ် သိမ်းပြီးပြီ'));
  }

  function deleteImage(image) {
    if (!image.id) return;
    run(async () => {
      await api.delete(`${base}/${image.id}`);
      setConfirmDeleteId(null);
      const remaining = images.filter((i) => i.id !== image.id);
      await refresh(remaining.map((img, i) => ({
        ...img, displayOrder: i, isPrimary: img.isPrimary || (image.isPrimary && i === 0),
      })));
    }, t('ပုံ ဖျက်ပြီးပြီ'));
  }

  const iconBtn = `${btnGhostCls} w-12 px-0`;

  return (
    <div className="mt-3 rounded-3xl border border-line bg-surface-2/70 p-4 shadow-soft">
      <p className="text-sm text-muted">
        {images.length} / {MAX_PRODUCT_IMAGES} · {t('ပုံ အများဆုံး ၈ ပုံသာ ထည့်နိုင်ပါတယ်')}
      </p>
      {loading && <Loading />}
      {!loading && loadError && images.length === 0 && (
        <p className="mt-2 text-sm text-warning">{t('ပုံစာရင်း ဖတ်လို့မရပါ')}</p>
      )}
      {!loading && images.length === 0 && !legacyUrl && <Empty text={t('ပုံ မရှိသေးပါ')} />}
      {!loading && images.length === 0 && legacyUrl && (
        <div className="mt-3 flex items-center gap-3">
          <img src={legacyUrl} alt="" loading="lazy"
            className="h-16 w-16 rounded-2xl object-cover ring-1 ring-line" />
          <p className="text-sm text-muted">{t('လက်ရှိ ပုံ URL (ဒီနေရာက စီမံလို့မရ)')}</p>
        </div>
      )}

      {images.length > 0 && (
        <ul className="mt-3 space-y-2">
          {images.map((image, index) => (
            <li key={image.id || `${image.url}-${index}`}
              className="flex flex-wrap items-center gap-3 rounded-3xl border border-line bg-surface p-3 shadow-soft">
              <img src={image.url} alt={image.altText || ''} loading="lazy"
                className="aspect-square h-16 w-16 shrink-0 rounded-2xl object-cover ring-1 ring-line" />
              <div className="min-w-0 flex-1">
                {image.isPrimary && (
                  <span className={`${chipCls} bg-tint text-primary`}>{t('အဓိကပုံ')}</span>
                )}
                {image.altText && (
                  <p className="mt-1 truncate text-meta text-muted">{image.altText}</p>
                )}
              </div>
              {confirmDeleteId === (image.id || image.url) ? (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-danger">{t('ဒီပုံကို ဖျက်မှာ သေချာလား?')}</span>
                  <button type="button" className={`${btnCls} px-3`}
                    disabled={busy || readOnly} onClick={() => deleteImage(image)}>
                    {t('ပုံ ဖျက်မယ်')}
                  </button>
                  <button type="button" className={`${btnGhostCls} px-3`}
                    disabled={busy} onClick={() => setConfirmDeleteId(null)}>
                    {t('မလုပ်တော့ပါ')}
                  </button>
                </span>
              ) : (
                <span className="flex flex-wrap items-center gap-2">
                  {!image.isPrimary && (
                    <button type="button" className={`${btnGhostCls} px-3 text-meta`}
                      disabled={busy || readOnly || !image.id} onClick={() => setPrimary(image)}>
                      <IconStar className="h-4 w-4" />
                      {t('အဓိကပုံ သတ်မှတ်မယ်')}
                    </button>
                  )}
                  <button type="button" className={iconBtn} aria-label={t('အပေါ်ရွှေ့မယ်')}
                    title={t('အပေါ်ရွှေ့မယ်')}
                    disabled={busy || readOnly || index === 0 || !image.id}
                    onClick={() => reorder(index, -1)}>
                    <IconChevronUp className="h-4 w-4" />
                  </button>
                  <button type="button" className={iconBtn} aria-label={t('အောက်ရွှေ့မယ်')}
                    title={t('အောက်ရွှေ့မယ်')}
                    disabled={busy || readOnly || index === images.length - 1 || !image.id}
                    onClick={() => reorder(index, 1)}>
                    <IconChevronDown className="h-4 w-4" />
                  </button>
                  <button type="button" className={`${iconBtn} text-danger`}
                    aria-label={t('ပုံ ဖျက်မယ်')} title={t('ပုံ ဖျက်မယ်')}
                    disabled={busy || readOnly || !image.id}
                    onClick={() => setConfirmDeleteId(image.id || image.url)}>
                    <IconTrash className="h-4 w-4" />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 space-y-3 border-t border-line pt-3">
        <Field label={t('ပုံ အစားထိုး စာသား (မထည့်လည်းရ)')}>
          <input className={inputCls} maxLength={300} value={altText}
            disabled={readOnly || busy || atMax}
            onChange={(e) => setAltText(e.target.value)} />
        </Field>
        <form className="flex flex-wrap items-end gap-2" onSubmit={addByUrl}>
          <div className="min-w-0 flex-1">
            <Field label={t('ပုံ URL')}>
              <input className={inputCls} type="url" value={url} placeholder="https://…"
                disabled={readOnly || busy || atMax}
                onChange={(e) => setUrl(e.target.value)} />
            </Field>
          </div>
          <button className={`${btnCls} gap-2`} disabled={readOnly || busy || atMax || !url.trim()}>
            <IconPlus className="h-4 w-4" />
            {t('URL ဖြင့် ထည့်မယ်')}
          </button>
        </form>
        <label className={`${btnGhostCls} gap-2 ${readOnly || busy || atMax
          ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}>
          <IconUpload className="h-4 w-4" />
          {t('ပုံ ရွေးပြီး upload လုပ်မယ်')}
          <input type="file" accept="image/*" className="hidden"
            disabled={readOnly || busy || atMax} onChange={uploadFile} />
        </label>
        <SubmitFeedback error={error} done={done} />
      </div>
    </div>
  );
}

/** Stock in words (mockup v3 screen 2): colour never alone. */
export function stockWords(stock, soldOut, t) {
  if (soldOut || stock === 0) return { text: t('Stock ကုန်'), cls: 'text-danger' };
  if (stock !== null && stock <= 5) {
    return { text: `${t('Stock နည်း')} · ${stock} ${t('ခုသာ ကျန်')}`, cls: 'text-warning' };
  }
  if (stock !== null) return { text: `${stock} ${t('ခု လက်ကျန်ရှိ')}`, cls: 'text-success' };
  return { text: t('ရောင်းချနေ'), cls: 'text-success' };
}

/** "42,000" + small currency, mockup .amt grammar. */
function Amount({ minor, currency }) {
  const text = formatMinor(minor, currency);
  const number = text.endsWith(` ${currency}`) ? text.slice(0, -currency.length - 1) : text;
  return (
    <span className="shrink-0 text-right">
      <span className="block whitespace-nowrap text-sm font-extrabold tabular-nums text-ink">
        {number}
      </span>
      <span className="block text-[10.5px] font-semibold tracking-[0.06em] text-faint">
        {currency}
      </span>
    </span>
  );
}

function KvRow({ label, children, valueCls = 'text-ink' }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-3 text-[13.5px] last:border-b-0">
      <dt className="shrink-0 text-muted">{label}</dt>
      <dd className={`min-w-0 text-right font-bold tabular-nums ${valueCls}`}>{children}</dd>
    </div>
  );
}

/**
 * One shop listing (mockup v3 screens 2 + 10): 72px list row —
 * 46px thumb, name, SKU · stock-in-words meta, right-aligned price —
 * tap opens the product bottom sheet. Publish / images / archive /
 * variant price management stays below the row, unchanged.
 */
export function ShopProductItem({
  shopId, product, currency, readOnly, categoryText, onChanged,
}) {
  const { t } = useI18n();
  const [published, setPublished] = useState(() => isPublished(product));
  const [imagesOpen, setImagesOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const { busy, error, done, run } = useSubmit();

  useEffect(() => { setPublished(isPublished(product)); }, [product]);

  const name = productDisplayName(product, t('(အမည်မရှိ)'));
  const image = primaryImageUrl(product);
  const stock = productStock(product);
  const soldOut = isSoldOut(product);
  const words = stockWords(stock, soldOut, t);
  const imageCount = Array.isArray(product.images) ? product.images.length : null;
  const variants = productVariants(product);
  const brand = brandName(product);
  const category = categoryName(product) || (categoryEnum(product) ? categoryText : '');
  const sku = variants.find((v) => v.sku)?.sku || '';
  const expiry = variants.map((v) => v.expiryDate).filter(Boolean).sort()[0];
  const expiryDays = expiry
    ? Math.floor((new Date(`${String(expiry).slice(0,10)}T00:00:00Z`) - Date.now()) / 86400000)
    : null;
  const meta = [sku, brand && !name.includes(brand) ? brand : '', category]
    .filter(Boolean).join(' · ');
  const description = productDescription(product);
  const ingredients = productIngredients(product);
  const skinTypes = product.skin_types || product.skinTypes || [];
  const concerns = product.target_concerns || product.targetConcerns || [];
  const detailChips = [
    ...(Array.isArray(skinTypes) ? skinTypes : []),
    ...(Array.isArray(concerns) ? concerns : []),
    ...ingredients.slice(0, 3),
  ].filter(Boolean);

  function togglePublished() {
    const next = !published;
    setPublished(next);
    run(async () => {
      try {
        await api.patch(`/shops/${shopId}/products/${product.id}`, { isPublished: next });
      } catch (err) {
        setPublished(!next);
        throw err;
      }
      onChanged();
    }, t('သိမ်းပြီးပြီ'));
  }

  function archive() {
    run(async () => {
      await api.delete(`/shops/${shopId}/products/${product.id}`);
      setConfirmArchive(false);
      onChanged();
    }, t('ဖယ်ရှားပြီးပြီ'));
  }

  return (
    <div className="py-1 first:pt-1 last:pb-1">
      {/* Mockup row: min-height 72px, 46px thumb, price right. */}
      <div className="flex min-h-[72px] items-center gap-[13px] py-3">
        <button type="button" onClick={() => setDetailOpen(true)} aria-haspopup="dialog"
          aria-label={name} className="shrink-0 rounded-2xl">
          {image ? (
            <img src={image} alt="" loading="lazy"
              className="h-[46px] w-[46px] rounded-2xl object-cover ring-1 ring-line" />
          ) : (
            <span className="relative flex h-[46px] w-[46px] items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-primary-soft to-tint text-primary ring-1 ring-line">
              <IconBox className="h-5 w-5" />
            </span>
          )}
        </button>
        <button type="button" onClick={() => setDetailOpen(true)} aria-haspopup="dialog"
          className="min-w-0 flex-1 py-1 text-left">
          <span className="block truncate text-sm font-semibold leading-[1.45] text-ink">
            {name}
          </span>
          <span className="mt-[3px] block truncate text-xs leading-[1.5] text-muted">
            {meta && <>{meta} · </>}
            <span className={`font-bold ${words.cls}`}>{words.text}</span>
            {expiryDays !== null && expiryDays <= 30 && (
              <span className={`${chipCls} ml-2 ${expiryDays < 0 ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                {expiryDays < 0 ? t('သက်တမ်းကုန်ပြီ') : `${t('သက်တမ်း')} ${expiryDays} ${t('ရက် ကျန်')}`}
              </span>
            )}
            {!published && (
              <span className={`${chipCls} ml-2 bg-warning-soft text-warning`}>
                {t('ဆိုင်မျက်နှာမှာ မပြထား')}
              </span>
            )}
          </span>
        </button>
        <Amount minor={productPriceMinor(product)} currency={currency} />
      </div>

      {/* Screen 10: product detail bottom sheet. */}
      <BottomSheet open={detailOpen} title={name} onClose={() => setDetailOpen(false)}>
        <div className="relative mb-[18px] h-[190px] overflow-hidden rounded-3xl bg-gradient-to-br from-primary-soft to-tint shadow-soft ring-1 ring-line">
          {image ? (
            <img src={image} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full items-center justify-center text-primary">
              <IconBox className="h-14 w-14" />
            </span>
          )}
          <span className={`${chipCls} absolute left-3.5 top-3.5 ${
            soldOut ? 'bg-danger-soft text-danger'
              : stock !== null && stock <= 5 ? 'bg-warning-soft text-warning'
                : 'bg-success-soft text-success'}`}>
            {words.text}
          </span>
        </div>
        {(brand || category) && (
          <p className="text-[11px] font-extrabold uppercase tracking-[0.11em] text-faint">
            {[brand, category].filter(Boolean).join(' · ')}
          </p>
        )}
        {description && (
          <p className="mt-2 text-[13.5px] leading-[1.65] text-muted">{description}</p>
        )}
        {detailChips.length > 0 && (
          <p className="mt-3.5 flex flex-wrap gap-[7px]">
            {detailChips.map((chip, i) => (
              <span key={`${chip}-${i}`}
                className={`${chipCls} ${i < 2 ? 'bg-success-soft text-success' : 'bg-surface-2 text-muted'}`}>
                {t(String(chip))}
              </span>
            ))}
          </p>
        )}
        <dl className="mt-4">
          <KvRow label={t('ဈေးနှုန်း')}>
            {formatMinor(productPriceMinor(product), currency)}
          </KvRow>
          <KvRow label={t('လက်ကျန်')} valueCls={words.cls}>{words.text}</KvRow>
          {sku && <KvRow label="SKU">{sku}</KvRow>}
          <KvRow label={t('ဆိုင်မျက်နှာ')}>
            {published ? t('ဆိုင်မျက်နှာမှာ ပြထားတယ်') : t('ဆိုင်မျက်နှာမှာ မပြထား')}
          </KvRow>
          {variants.length > 0 && (
            <KvRow label={t('Variant များ')}>
              {variants.map((v) => v.name || v.sku || v.id).filter(Boolean).join(', ')}
            </KvRow>
          )}
        </dl>
        {(product.variants || []).map((v, i) => v.id && (
          <div key={`set-stock-${v.id}`}
            className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-3xl border border-line bg-surface-2/70 px-4 py-3.5 shadow-soft">
            <span className="min-w-0 text-[13px] font-semibold text-ink">
              {variants[i]?.name || t('Variant')}
              <span className="block text-xs font-medium text-muted">
                {t('လက်ကျန်')} {variants[i]?.stock ?? 0}
              </span>
            </span>
            <SetStockControl shopId={shopId} variantId={v.id}
              current={variants[i]?.stock ?? 0} readOnly={readOnly}
              onSaved={onChanged} label={variants[i]?.name || name} />
          </div>
        ))}
        <div className="mt-5 grid grid-cols-[1fr_1.5fr] gap-2.5">
          <button type="button" className={btnGhostCls}
            onClick={() => setImagesOpen(true)}>
            {t('ပြင်မယ်')}
          </button>
          <Link to={`/shops/${shopId}/inventory`} className={btnCls}>
            {t('Stock ထပ်ဖြည့်မယ်')}
          </Link>
        </div>

        <div className="mt-5 border-t border-dashed border-line-strong pt-4">
          <p className="mb-3 flex items-center gap-2.5 text-[11px] font-extrabold uppercase tracking-[0.13em] text-brand"><span className="section-bar" aria-hidden="true" />
            {t('စီမံခန့်ခွဲမှု')}
          </p>
      <div className="flex flex-wrap items-center gap-2 pb-3">
        <button type="button" role="switch" aria-checked={published}
          aria-label={t('ဆိုင်မျက်နှာမှာ ပြမယ်')}
          className={`${published ? btnCls : btnGhostCls} gap-2`}
          disabled={busy || readOnly} onClick={togglePublished}>
          {published ? <IconEye className="h-4 w-4" /> : <IconEyeOff className="h-4 w-4" />}
          {published ? t('ဆိုင်မျက်နှာမှာ ပြထားတယ်') : t('ဆိုင်မျက်နှာမှာ ပြမယ်')}
        </button>
        <button type="button" className={`${btnGhostCls} gap-2`}
          aria-expanded={imagesOpen} onClick={() => setImagesOpen((o) => !o)}>
          <IconImage className="h-4 w-4" />
          {imagesOpen ? t('ပုံများ ပိတ်မယ်') : t('ပုံများ စီမံမယ်')}
          {imageCount !== null && ` (${imageCount})`}
        </button>
        {!confirmArchive && (
          <button type="button" className={`${btnGhostCls} gap-2 text-danger`}
            disabled={busy || readOnly} onClick={() => setConfirmArchive(true)}>
            <IconTrash className="h-4 w-4" />
            {t('ဖယ်ရှားမယ်')}
          </button>
        )}
        <SubmitFeedback error={error} done={done} />
      </div>

      {confirmArchive && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-3xl border border-danger-soft bg-danger-soft/50 shadow-soft p-3">
          <p className="min-w-0 flex-1 text-sm text-danger">
            {t('ဒီပစ္စည်းကို ဆိုင်စာရင်းမှ ဖယ်ရှားမှာ သေချာလား?')}{' '}
            {t('အော်ဒါမှတ်တမ်းများ မပျက်ပါ။')}
          </p>
          <button type="button" className={btnCls} disabled={busy || readOnly} onClick={archive}>
            {t('ဖယ်ရှားမယ်')}
          </button>
          <button type="button" className={btnGhostCls} disabled={busy}
            onClick={() => setConfirmArchive(false)}>
            {t('မလုပ်တော့ပါ')}
          </button>
        </div>
      )}

      {imagesOpen && (
        <ImageManager shopId={shopId} product={product} readOnly={readOnly}
          onChanged={onChanged} />
      )}

      {(product.variants || []).map((v, i) => (
        <div key={v.id || i} className="border-t border-dashed border-line-strong py-2.5 text-sm">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="min-w-0 text-muted">
              {variants[i]?.name || t('Variant')}
              {variants[i]?.sku ? ` · ${variants[i].sku}` : ''}
              {' · '}{t('လက်ကျန်')} {variants[i]?.stock ?? 0}
              {variants[i]?.soldOut && <> · <SoldOutBadge /></>}
            </span>
            <span className="font-bold tabular-nums text-ink">
              {formatMinor(variants[i]?.priceMinor, currency)}
            </span>
          </p>
          {v.id && (
            <PriceEditor shopId={shopId} variant={{ ...v, priceMinor: variants[i]?.priceMinor }}
              currency={currency} readOnly={readOnly} onSaved={onChanged} />
          )}
        </div>
      ))}

        </div>
      </BottomSheet>
    </div>
  );
}
