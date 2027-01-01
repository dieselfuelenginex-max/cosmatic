import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n.jsx';
import { brandName, categoryName, productImages } from '../lib/catalog.js';
import { chipCls, sectionTitleCls } from './ui.jsx';
import { IconImage, IconX } from './icons.jsx';

/** Centered modal sheet (mobile: near-fullscreen, desktop: card). */
export function Modal({ title, onClose, children }) {
  const { t } = useI18n();
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center sm:items-center sm:p-5"
      role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label={t('ပိတ်မယ်')}
        className="absolute inset-0 bg-black/40" onClick={onClose} />
      <section className="relative flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-card bg-surface shadow-xl sm:rounded-card">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 className={`${sectionTitleCls} min-w-0 truncate`}>{title}</h2>
          <button type="button" aria-label={t('ပိတ်မယ်')} onClick={onClose} autoFocus
            className="flex h-12 w-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-background">
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
      </section>
    </div>
  );
}

/** Main image + thumbnail strip. `images` are normalized catalog images. */
export function ImageGallery({ images, name = '' }) {
  const { t } = useI18n();
  const list = images || [];
  const [index, setIndex] = useState(0);
  const urlsKey = list.map((i) => i.url).join('|');
  useEffect(() => { setIndex(0); }, [urlsKey]);
  const current = list[Math.min(index, Math.max(0, list.length - 1))];
  if (!current) {
    return (
      <span className="flex aspect-square w-full items-center justify-center rounded-card bg-primary-soft text-primary sm:aspect-[4/3]">
        <IconImage className="h-12 w-12" />
      </span>
    );
  }
  return (
    <div>
      <img src={current.url} alt={current.altText || name} loading="lazy"
        className="aspect-square w-full rounded-card object-cover sm:aspect-[4/3]" />
      {list.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {list.map((img, i) => (
            <button key={`${img.id || img.url}-${i}`} type="button"
              aria-label={`${t('ပုံ')} ${i + 1}`}
              aria-pressed={i === index}
              onClick={() => setIndex(i)}
              className={`shrink-0 overflow-hidden rounded-control border-2 ${
                i === index ? 'border-primary' : 'border-transparent opacity-70'}`}>
              <img src={img.url} alt={img.altText || ''} loading="lazy"
                className="h-16 w-16 object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function SoldOutBadge({ className = '' }) {
  const { t } = useI18n();
  return (
    <span className={`${chipCls} bg-danger-soft text-danger ${className}`}>
      {t('ကုန်သွားပြီ')}
    </span>
  );
}

/** Brand + category chips, whichever the payload carries. */
export function BrandCategoryChips({ product, categoryLabel }) {
  const brand = brandName(product);
  const category = categoryLabel || categoryName(product);
  if (!brand && !category) return null;
  return (
    <span className="flex flex-wrap items-center gap-2">
      {brand && <span className={`${chipCls} bg-primary-soft text-primary`}>{brand}</span>}
      {category && <span className={`${chipCls} bg-background text-muted`}>{category}</span>}
    </span>
  );
}

/** Convenience: gallery straight from a product payload. */
export function ProductGallery({ product, name }) {
  return <ImageGallery images={productImages(product)} name={name} />;
}
