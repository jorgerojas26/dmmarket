export const ACCENTS = [
    { id: 'blue', label: 'Azul', hex: '#3b82f6' },
    { id: 'amber', label: 'Ámbar', hex: '#f59e0b' },
    { id: 'emerald', label: 'Verde', hex: '#10b981' },
    { id: 'violet', label: 'Violeta', hex: '#a855f7' },
    { id: 'cyan', label: 'Cian', hex: '#06b6d4' },
    { id: 'rose', label: 'Rosa', hex: '#ec4899' },
];

export const MARKS = [
    { id: 'circle', label: 'Círculo' },
    { id: 'square', label: 'Cuadrado' },
    { id: 'triangle', label: 'Triángulo' },
    { id: 'diamond', label: 'Rombo' },
    { id: 'hexagon', label: 'Hexágono' },
];

export const DEFAULT_IDENTITY = {
    code: 'DM',
    name: 'Sistema de reportes',
    accent: 'blue',
    mark: 'circle',
    legalName: 'ALIMENTOS DM MARKET, C.A.',
    taxId: 'J-41270446-0',
    address: 'CALLE ILUSTRES PROCERES LOCAL NRO S/N SECTOR CENTRO ALTAGRACIA DE ORITUCO ZONA POSTAL 2320.',
};

const listeners = new Set();
let current = DEFAULT_IDENTITY;

export const accentHex = (id) => (ACCENTS.find((accent) => accent.id === id) || ACCENTS[0]).hex;

export const identityAlias = (identity) =>
    identity.name.toLowerCase() === identity.code.toLowerCase() ? '' : identity.name;

export function validIdentity(value) {
    if (
        !value ||
        !/^[A-Z0-9]{2,6}$/.test(value.code || '') ||
        typeof value.name !== 'string' ||
        !value.name.trim() ||
        !ACCENTS.some((accent) => accent.id === value.accent) ||
        !MARKS.some((mark) => mark.id === value.mark) ||
        [value.legalName, value.taxId, value.address].some((field) => typeof field !== 'string')
    )
        return null;
    return {
        code: value.code,
        name: value.name,
        accent: value.accent,
        mark: value.mark,
        legalName: value.legalName,
        taxId: value.taxId,
        address: value.address,
    };
}

export const currentIdentity = () => current;

export function subscribeIdentity(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

const firstLetter = (code) => (String(code).replace(/[^A-Za-z0-9]/g, '')[0] || '?').toUpperCase();

const channels = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16));

const blend = (hex, target, ratio) =>
    `#${channels(hex)
        .map((channel) =>
            Math.round(channel + (target - channel) * ratio)
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;

function applyAccent(accent) {
    const style = document.documentElement.style;
    const rgb = channels(accent).join(', ');
    style.setProperty('--brand-accent', accent);
    style.setProperty('--brand-accent-rgb', rgb);
    style.setProperty('--brand-accent-strong', blend(accent, 0, 0.18));
    style.setProperty('--brand-accent-light', blend(accent, 255, 0.35));
    style.setProperty('--bs-primary', accent);
    style.setProperty('--bs-primary-rgb', rgb);
}

function favicon(identity) {
    const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
        `<rect width="64" height="64" rx="14" fill="${accentHex(identity.accent)}"/>` +
        `<text x="32" y="46" text-anchor="middle" font-family="Helvetica,Arial,sans-serif" font-size="38" font-weight="700" fill="#ffffff">${firstLetter(identity.code)}</text>` +
        `</svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function meta(name) {
    let tag = document.head.querySelector(`meta[name="${name}"]`);
    if (!tag) {
        tag = document.createElement('meta');
        tag.name = name;
        document.head.appendChild(tag);
    }
    return tag;
}

export function applyIdentity(value) {
    const identity = validIdentity(value) || DEFAULT_IDENTITY;
    const accent = accentHex(identity.accent);
    applyAccent(accent);
    document.documentElement.dataset.brandMark = identity.mark;
    document.title = `${identity.code} · ${identity.name}`;
    meta('theme-color').content = accent;
    for (const link of document.head.querySelectorAll('link[rel="icon"]:not([data-brand-icon])')) link.remove();
    let icon = document.head.querySelector('link[rel="icon"][data-brand-icon]');
    if (!icon) {
        icon = document.createElement('link');
        icon.rel = 'icon';
        icon.type = 'image/svg+xml';
        icon.dataset.brandIcon = '';
        document.head.appendChild(icon);
    }
    icon.href = favicon(identity);
    current = identity;
    for (const listener of listeners) listener(identity);
    return identity;
}

export async function loadIdentity() {
    try {
        const response = await fetch('/identity.json', { headers: { Accept: 'application/json' } });
        applyIdentity(response.ok ? await response.json() : null);
    } catch {
        applyIdentity(null);
    }
    return current;
}
