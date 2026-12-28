import { useEffect, useState } from 'react';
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
import { BrandCategoryChips, SoldOutBadge } from '../components/catalog-ui.jsx';
import {
  categoryEnum, categoryName, imagesFromResponse, isPublished, isSoldOut,
  isStorageNotConfiguredError, moveImage, primaryImageUrl, productDisplayName,
  productImages, productPriceMinor, productStock, productVariants,
  scaledDimensions, uploadPayloadFromDataUrl,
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

  const iconBtn = `${btnGhostCls} w-11 px-0`;

  return (
    <div className="mt-3 rounded-card border border-line bg-background/60 p-3">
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
            className="h-16 w-16 rounded-control object-cover" />
          <p className="text-sm text-muted">{t('လက်ရှိ ပုံ URL (ဒီနေရာက စီမံလို့မရ)')}</p>
        </div>
      )}

      {images.length > 0 && (
        <ul className="mt-3 space-y-2">
          {images.map((image, index) => (
            <li key={image.id || `${image.url}-${index}`}
              className="flex flex-wrap items-center gap-3 rounded-control border border-line bg-surface p-2">
              <img src={image.url} alt={image.altText || ''} loading="lazy"
                className="aspect-square h-16 w-16 shrink-0 rounded-control object-cover" />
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

/**
 * One shop listing: thumbnail, brand/category, sold-out + publish
 * state, publish toggle, archive, image manager, variant prices.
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
  const imageCount = Array.isArray(product.images) ? product.images.length : null;
  const variants = productVariants(product);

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
    <div className="py-4 first:pt-2 last:pb-1">
      <div className="flex items-start gap-3">
        {image ? (
          <img src={image} alt="" loading="lazy"
            className="aspect-square h-16 w-16 shrink-0 rounded-control object-cover" />
        ) : (
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-control bg-tint text-primary">
            <IconBox className="h-7 w-7" />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <button type="button" onClick={() => setDetailOpen(true)}
            className="block min-h-12 w-full text-left" aria-haspopup="dialog">
            <span className="line-clamp-2 break-words font-medium leading-relaxed text-ink">{name}</span>
          </button>
          <p className="mt-2 flex flex-wrap items-center gap-2">
            <BrandCategoryChips product={product}
              categoryLabel={categoryName(product)
                || (categoryEnum(product) ? categoryText : '')} />
            {soldOut ? (
              <SoldOutBadge />
            ) : stock !== null && stock <= 5 ? (
              <span className={`${chipCls} bg-warning-soft text-warning`}>{t('Stock နည်း')}</span>
            ) : (
              <span className={`${chipCls} bg-success-soft text-success`}>{t('ရောင်းချနေ')}</span>
            )}
            {!published && (
              <span className={`${chipCls} bg-warning-soft text-warning`}>
                {t('ဆိုင်မျက်နှာမှာ မပြထား')}
              </span>
            )}
          </p>
          <p className="mt-2 text-sm">
            <span className="font-semibold text-ink">
              {formatMinor(productPriceMinor(product), currency)}
            </span>
            <span className="text-muted">{' · '}Stock: {stock ?? 0}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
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
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-card border border-danger-soft bg-danger-soft/50 p-3">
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
        <div key={v.id || i} className="mt-2 border-t border-line pt-2 text-sm">
          <p>
            {variants[i]?.name || 'Variant'} · {t('ဈေးနှုန်း')}:{' '}
            {formatMinor(variants[i]?.priceMinor, currency)} ·
            Stock: {variants[i]?.stock ?? 0}
            {variants[i]?.soldOut && <> · <SoldOutBadge /></>}
          </p>
          {v.id && (
            <PriceEditor shopId={shopId} variant={{ ...v, priceMinor: variants[i]?.priceMinor }}
              currency={currency} readOnly={readOnly} onSaved={onChanged} />
          )}
        </div>
      ))}
      <BottomSheet open={detailOpen} title={name} onClose={() => setDetailOpen(false)}>
        {image && <img src={image} alt="" className="mb-4 aspect-square w-full rounded-card object-cover" />}
        <dl className="divide-y divide-line text-sm">
          <div className="flex justify-between gap-3 py-3"><dt className="text-muted">{t('ဈေးနှုန်း')}</dt>
            <dd className="font-semibold text-ink">{formatMinor(productPriceMinor(product), currency)}</dd></div>
          <div className="flex justify-between gap-3 py-3"><dt className="text-muted">Stock</dt>
            <dd className="font-semibold text-ink">{stock ?? 0}</dd></div>
          <div className="flex justify-between gap-3 py-3"><dt className="text-muted">{t('အခြေအနေ')}</dt>
            <dd className="font-semibold text-ink">{soldOut ? t('Stock ကုန်') : t('ရောင်းချနေ')}</dd></div>
          {variants.length > 0 && (
            <div className="py-3"><dt className="text-muted">Variants</dt>
              <dd className="mt-1 text-ink">{variants.map((v) => v.name || v.variant_name || v.sku || v.id).join(', ')}</dd></div>
          )}
        </dl>
      </BottomSheet>
    </div>
  );
}
