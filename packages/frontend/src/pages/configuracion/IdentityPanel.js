import { updateIdentity } from 'api/identity';
import { useAuth } from 'auth/context';
import { ACCENTS, applyIdentity, identityAlias, MARKS } from 'branding/identity';
import BrandMark from 'components/BrandMark';
import { useIdentity } from 'context/identity';
import { useEffect, useState } from 'react';
import './identity.css';

const FIELDS = ['code', 'name', 'accent', 'mark', 'legalName', 'taxId', 'address'];
const PRINTED_LIMITS = { legalName: 64, taxId: 24, address: 160 };
const validCode = (code) => /^[A-Za-z0-9]{2,6}$/.test(code.trim());
const validName = (name) => Boolean(name.trim()) && name.trim().length <= 48;

function trimmed(draft) {
    return {
        ...draft,
        code: draft.code.trim().toUpperCase(),
        name: draft.name.trim(),
        legalName: draft.legalName.trim(),
        taxId: draft.taxId.trim(),
        address: draft.address.trim(),
    };
}

export default function IdentityPanel() {
    const { can, runPrivileged } = useAuth();
    const { identity } = useIdentity();
    const editable = can('preferences.read') && can('preferences.update');
    const [draft, setDraft] = useState(identity);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState('');
    const [saveError, setSaveError] = useState('');

    useEffect(() => {
        setDraft(identity);
    }, [
        identity.code,
        identity.name,
        identity.accent,
        identity.mark,
        identity.legalName,
        identity.taxId,
        identity.address,
    ]);

    const preview = trimmed(draft);
    const alias = identityAlias(preview);
    const changed = FIELDS.some((field) => preview[field] !== identity[field]);
    const complete =
        validCode(draft.code) &&
        validName(draft.name) &&
        Object.entries(PRINTED_LIMITS).every(([field, limit]) => draft[field].length <= limit);

    const change = (field) => (event) => {
        const value = field === 'code' ? event.target.value.toUpperCase() : event.target.value;
        setDraft((current) => ({ ...current, [field]: value }));
        setMessage('');
    };

    const save = async () => {
        if (!editable || saving || !changed || !complete) return;
        setSaving(true);
        setMessage('');
        setSaveError('');
        try {
            applyIdentity(await runPrivileged(() => updateIdentity(preview)));
            setMessage('Identidad guardada. Se aplica a todos los usuarios de este sistema.');
        } catch (failure) {
            if (failure.name === 'AbortError') return;
            setSaveError(failure.message || 'No se pudo guardar la identidad.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="report-settings" aria-labelledby="system-identity-title">
            <header className="report-settings__header">
                <h1 id="system-identity-title">Identidad del sistema</h1>
                <p>Cómo se reconoce este negocio en la pestaña del navegador, en la barra superior y al entrar.</p>
                {!editable && <span className="report-settings__badge">Solo lectura</span>}
            </header>
            <section className="report-settings__section">
                <div className="identity-preview" aria-hidden="true">
                    <span className="identity-preview-brand">
                        <BrandMark mark={draft.mark} size={16} />
                        <span className="identity-preview-code">{preview.code || '··'}</span>
                        {alias && <span className="identity-preview-name">{alias}</span>}
                    </span>
                </div>
                <p className="report-settings__note" aria-live="polite">
                    {`En la pestaña del navegador: ${preview.code || '··'} · ${preview.name || 'Sin nombre'}`}
                </p>
                <div className="report-settings__row identity-fields">
                    <div>
                        <h2>Código</h2>
                        <p>Entre 2 y 6 letras o números. Es la señal más rápida para reconocer el sistema.</p>
                    </div>
                    <div className="identity-field">
                        <label htmlFor="identity-code" className="visually-hidden">
                            Código
                        </label>
                        <input
                            id="identity-code"
                            type="text"
                            value={draft.code}
                            onChange={change('code')}
                            maxLength={6}
                            autoComplete="off"
                            placeholder="ASIVEN"
                            spellCheck="false"
                            disabled={!editable || saving}
                            aria-invalid={draft.code ? !validCode(draft.code) : undefined}
                        />
                    </div>
                </div>
                <div className="report-settings__row identity-fields">
                    <div>
                        <h2>Nombre</h2>
                        <p>Nombre del negocio. Acompaña al código en la barra superior.</p>
                    </div>
                    <div className="identity-field">
                        <label htmlFor="identity-name" className="visually-hidden">
                            Nombre
                        </label>
                        <input
                            id="identity-name"
                            type="text"
                            value={draft.name}
                            onChange={change('name')}
                            maxLength={48}
                            autoComplete="off"
                            placeholder="Distribuidora DMMarket"
                            disabled={!editable || saving}
                            aria-invalid={draft.name ? !validName(draft.name) : undefined}
                        />
                    </div>
                </div>
                <div className="report-settings__row">
                    <div>
                        <h2 id="identity-printed-label">Datos impresos</h2>
                        <p id="identity-printed-help">
                            Encabezado de los reportes en PDF. Se guarda por separado de la identidad visual.
                        </p>
                    </div>
                    <div className="identity-printed">
                        <label htmlFor="identity-legal-name">
                            <span>Razón social</span>
                            <input
                                id="identity-legal-name"
                                type="text"
                                value={draft.legalName}
                                onChange={change('legalName')}
                                maxLength={PRINTED_LIMITS.legalName}
                                autoComplete="off"
                                disabled={!editable || saving}
                            />
                        </label>
                        <label htmlFor="identity-tax-id">
                            <span>R.I.F.</span>
                            <input
                                id="identity-tax-id"
                                type="text"
                                value={draft.taxId}
                                onChange={change('taxId')}
                                maxLength={PRINTED_LIMITS.taxId}
                                autoComplete="off"
                                disabled={!editable || saving}
                            />
                        </label>
                        <label htmlFor="identity-address">
                            <span>Dirección</span>
                            <input
                                id="identity-address"
                                type="text"
                                value={draft.address}
                                onChange={change('address')}
                                maxLength={PRINTED_LIMITS.address}
                                autoComplete="off"
                                disabled={!editable || saving}
                            />
                        </label>
                    </div>
                </div>
                <div className="report-settings__row">
                    <div>
                        <h2 id="identity-accent-label">Color</h2>
                        <p id="identity-accent-help">
                            Tiñe el borde superior, la sección activa y el icono del navegador.
                        </p>
                    </div>
                    <fieldset
                        className="report-settings__currencies"
                        disabled={!editable || saving}
                        aria-busy={saving}
                        aria-labelledby="identity-accent-label"
                        aria-describedby="identity-accent-help"
                    >
                        {ACCENTS.map((accent) => (
                            <label key={accent.id} className="report-settings__option identity-option">
                                <input
                                    type="radio"
                                    name="accent"
                                    value={accent.id}
                                    checked={draft.accent === accent.id}
                                    onChange={() => {
                                        setDraft((current) => ({ ...current, accent: accent.id }));
                                        setMessage('');
                                    }}
                                />
                                <span>
                                    <span
                                        className="identity-swatch"
                                        style={{ background: accent.hex }}
                                        aria-hidden="true"
                                    />
                                    <small>{accent.label}</small>
                                </span>
                            </label>
                        ))}
                    </fieldset>
                </div>
                <div className="report-settings__row">
                    <div>
                        <h2 id="identity-mark-label">Forma</h2>
                        <p id="identity-mark-help">Distingue esta instalación sin depender del color.</p>
                    </div>
                    <fieldset
                        className="report-settings__currencies"
                        disabled={!editable || saving}
                        aria-busy={saving}
                        aria-labelledby="identity-mark-label"
                        aria-describedby="identity-mark-help"
                    >
                        {MARKS.map((mark) => (
                            <label key={mark.id} className="report-settings__option identity-option">
                                <input
                                    type="radio"
                                    name="mark"
                                    value={mark.id}
                                    checked={draft.mark === mark.id}
                                    onChange={() => {
                                        setDraft((current) => ({ ...current, mark: mark.id }));
                                        setMessage('');
                                    }}
                                />
                                <span>
                                    <BrandMark mark={mark.id} size={16} />
                                    <small>{mark.label}</small>
                                </span>
                            </label>
                        ))}
                    </fieldset>
                </div>
                {(saving || message) && (
                    <p role="status" className={saving ? 'report-settings__status' : 'report-settings__success'}>
                        {saving ? 'Guardando…' : message}
                    </p>
                )}
                {saveError && (
                    <p role="alert" className="report-settings__error">
                        {saveError}
                    </p>
                )}
                <div className="report-settings__footer">
                    <button
                        type="button"
                        className="btn btn-primary"
                        onClick={save}
                        disabled={!editable || saving || !changed || !complete}
                    >
                        Guardar identidad
                    </button>
                    <span>{changed ? 'Sin guardar' : 'Sin cambios'}</span>
                </div>
            </section>
        </section>
    );
}
