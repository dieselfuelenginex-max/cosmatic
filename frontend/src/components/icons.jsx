/**
 * Inline SVG icons (lucide-style, hand-written paths, no dependency).
 * Stroke 1.8, currentColor, 20px default. Pass className to resize.
 */
function base({ className = 'h-5 w-5', children }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const IconHome = (p) => base({ ...p, children: (<><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M9 22v-8h6v8" /></>) });
export const IconBox = (p) => base({ ...p, children: (<><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></>) });
export const IconLayers = (p) => base({ ...p, children: (<><path d="m12.83 2.18 8.5 3.91a1 1 0 0 1 0 1.82l-8.5 3.91a2 2 0 0 1-1.66 0l-8.5-3.91a1 1 0 0 1 0-1.82l8.5-3.91a2 2 0 0 1 1.66 0Z" /><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" /><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" /></>) });
export const IconBag = (p) => base({ ...p, children: (<><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" /></>) });
export const IconUsers = (p) => base({ ...p, children: (<><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>) });
export const IconSparkles = (p) => base({ ...p, children: (<><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3Z" /></>) });
export const IconSettings = (p) => base({ ...p, children: (<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.2 2.2M16.9 16.9l2.2 2.2M19.1 4.9l-2.2 2.2M7.1 16.9l-2.2 2.2" /></>) });
export const IconCrown = (p) => base({ ...p, children: (<><path d="m2 4 3 12h14l3-12-6 7-4-7-4 7-6-7Z" /><path d="M5 20h14" /></>) });
export const IconSearch = (p) => base({ ...p, children: (<><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></>) });
export const IconPlus = (p) => base({ ...p, children: (<><path d="M12 5v14M5 12h14" /></>) });
export const IconChart = (p) => base({ ...p, children: (<><path d="M3 3v18h18" /><path d="m7 15 4-6 4 3 5-8" /></>) });
export const IconAlert = (p) => base({ ...p, children: (<><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></>) });
export const IconWallet = (p) => base({ ...p, children: (<><path d="M21 12V7H5a2 2 0 0 1 0-4h14v4" /><path d="M3 5v14a2 2 0 0 0 2 2h16v-5" /><path d="M18 12a2 2 0 0 0 0 4h4v-4Z" /></>) });
export const IconStore = (p) => base({ ...p, children: (<><path d="m2 7 4.4-4h11.2L22 7" /><path d="M2 7v1a3 3 0 0 0 6 0 3 3 0 0 0 4 2.83A3 3 0 0 0 16 8a3 3 0 0 0 6 0V7" /><path d="M4 12v9h16v-9" /><path d="M9 21v-6h6v6" /></>) });
export const IconLogout = (p) => base({ ...p, children: (<><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>) });
export const IconChevronRight = (p) => base({ ...p, children: (<path d="m9 18 6-6-6-6" />) });
export const IconSend = (p) => base({ ...p, children: (<><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></>) });
export const IconGlobe = (p) => base({ ...p, children: (<><circle cx="12" cy="12" r="10" /><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" /><path d="M2 12h20" /></>) });
export const IconMore = (p) => base({ ...p, children: (<><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></>) });
export const IconMoney = (p) => base({ ...p, children: (<><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /><path d="M6 12h.01M18 12h.01" /></>) });
export const IconReceipt = (p) => base({ ...p, children: (<><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" /><path d="M8 7h8M8 11h8M8 15h5" /></>) });
export const IconTag = (p) => base({ ...p, children: (<><path d="M12.6 2.6 21.4 11.4a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-2.8 0L2.6 12.6A2 2 0 0 1 2 11.2V4a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6Z" /><circle cx="7.5" cy="7.5" r="1" fill="currentColor" /></>) });

export const IconCart = (p) => base({ ...p, children: (<><circle cx="8" cy="21" r="1" /><circle cx="19" cy="21" r="1" /><path d="M2.05 2.05h2l2.6 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" /></>) });
export const IconX = (p) => base({ ...p, children: (<><path d="M18 6 6 18" /><path d="m6 6 12 12" /></>) });
export const IconCopy = (p) => base({ ...p, children: (<><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>) });
export const IconCheck = (p) => base({ ...p, children: (<path d="M20 6 9 17l-5-5" />) });
export const IconTruck = (p) => base({ ...p, children: (<><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2" /><path d="M15 18h-5" /><path d="M15 8h4l3 5v4a1 1 0 0 1-1 1h-2" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></>) });
export const IconImage = (p) => base({ ...p, children: (<><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" /></>) });
export const IconMinus = (p) => base({ ...p, children: (<path d="M5 12h14" />) });
export const IconTrash = (p) => base({ ...p, children: (<><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M10 11v6M14 11v6" /></>) });
export const IconUser = (p) => base({ ...p, children: (<><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a8 8 0 0 1 16 0v1" /></>) });
export const IconShield = (p) => base({ ...p, children: (<><path d="M12 22s8-3.6 8-10V5l-8-3-8 3v7c0 6.4 8 10 8 10Z" /><path d="m9 11.5 2 2 4-4" /></>) });
export const IconKey = (p) => base({ ...p, children: (<><circle cx="7.5" cy="15.5" r="4.5" /><path d="m11 12 9.5-9.5" /><path d="M16 5l3 3" /></>) });
export const IconMapPin = (p) => base({ ...p, children: (<><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11Z" /><circle cx="12" cy="10" r="2.5" /></>) });
export const IconMail = (p) => base({ ...p, children: (<><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-10 6L2 7" /></>) });
export const IconEye = (p) => base({ ...p, children: (<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></>) });
export const IconEyeOff = (p) => base({ ...p, children: (<><path d="M9.9 4.24A9.5 9.5 0 0 1 12 4c6.5 0 10 8 10 8a13.2 13.2 0 0 1-1.67 2.68" /><path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3.5 8 10 8a9.7 9.7 0 0 0 5.39-1.61" /><path d="m2 2 20 20" /><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" /></>) });
export const IconUpload = (p) => base({ ...p, children: (<><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5" /><path d="M12 3v12" /></>) });
export const IconStar = (p) => base({ ...p, children: (<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01Z" />) });
export const IconChevronUp = (p) => base({ ...p, children: (<path d="m18 15-6-6-6 6" />) });
export const IconChevronDown = (p) => base({ ...p, children: (<path d="m6 9 6 6 6-6" />) });
export const IconSun = (p) => base({ ...p, children: (<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>) });
export const IconMoon = (p) => base({ ...p, children: (<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />) });
