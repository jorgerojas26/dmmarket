import { updateExpenseRecurrence } from 'api/expenses';
import { useAuth } from 'auth/context';
import Modal from 'components/Modal';
import { useExpenseRecurrences, useRefreshExpenses } from 'hooks/useExpenses';
import { useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';
import { amountLabel, dateLabel } from './format';

const baseAmount = (lineas = []) => lineas.reduce((sum, line) => sum + Number(line.montoBase), 0);

export default function RecurringManagerModal({ canManage, onClose, onEdit }) {
    const { data, error, mutate } = useExpenseRecurrences();
    const refresh = useRefreshExpenses();
    const { runPrivileged } = useAuth();
    const [busyId, setBusyId] = useState(null);
    const [actionError, setActionError] = useState('');

    const templates = data?.data || [];

    const toggle = async (template) => {
        if (busyId !== null) return;
        setBusyId(template.id);
        setActionError('');
        try {
            await runPrivileged(() =>
                updateExpenseRecurrence(template.id, {
                    nombre: template.nombre,
                    idProveedor: template.proveedor?.id ?? null,
                    descripcion: template.descripcion || null,
                    moneda: template.moneda,
                    diaDelMes: template.diaDelMes,
                    desde: template.desde,
                    hasta: template.hasta || null,
                    activa: !template.activa,
                    lineas: template.lineas.map((line) => ({
                        idCategoria: line.idCategoria,
                        montoBase: line.montoBase,
                    })),
                }),
            );
            await mutate();
            refresh();
        } catch (failure) {
            if (failure.name !== 'AbortError') setActionError(failure.message);
        } finally {
            setBusyId(null);
        }
    };

    return (
        <Modal
            show
            onHide={busyId !== null ? undefined : onClose}
            centered
            className="exp-modal exp-manager-modal"
            aria-labelledby="exp-manager-title"
        >
            <Modal.Header closeButton={busyId === null} closeLabel="Cerrar recurrentes">
                <div className="exp-manager-heading">
                    <Modal.Title id="exp-manager-title">Gastos recurrentes</Modal.Title>
                    <p className="exp-manager-subtitle">
                        Cada plantilla genera sola su gasto cada mes. Pausar deja de generarlos.
                    </p>
                </div>
            </Modal.Header>
            <Modal.Body>
                {actionError && (
                    <Alert variant="danger" role="alert">
                        {actionError}
                    </Alert>
                )}
                {error && (
                    <Alert variant="danger" role="alert">
                        {error.message}
                        <Button variant="link" onClick={() => mutate()}>
                            Reintentar
                        </Button>
                    </Alert>
                )}
                {!data && !error ? (
                    <div className="exp-manager-state">
                        <Spinner animation="border" size="sm" role="status" aria-label="Cargando recurrentes" />
                    </div>
                ) : null}
                {data && templates.length === 0 ? (
                    <div className="exp-manager-empty">
                        <strong>No hay gastos recurrentes</strong>
                        <span>Crea uno marcando «Se repite cada mes» al registrar un gasto.</span>
                    </div>
                ) : null}
                {templates.length > 0 ? (
                    <ul className={`exp-rec-list${canManage ? '' : ' exp-rec-list-readonly'}`}>
                        {templates.map((template) => {
                            const lines = template.lineas || [];
                            const meta = [template.proveedor?.nombre, ...lines.map((line) => line.categoria)]
                                .filter(Boolean)
                                .join(' · ');
                            const busy = busyId === template.id;
                            return (
                                <li
                                    key={template.id}
                                    className={`exp-rec-row${template.activa ? '' : ' exp-rec-row-paused'}`}
                                >
                                    <div className="exp-rec-main">
                                        <div className="exp-rec-title">
                                            <strong className="exp-rec-name" title={template.nombre}>
                                                {template.nombre}
                                            </strong>
                                            <span className={`exp-badge${template.activa ? ' exp-badge-done' : ''}`}>
                                                {template.activa ? 'Activa' : 'Pausada'}
                                            </span>
                                        </div>
                                        {meta && (
                                            <span className="exp-rec-meta" title={meta}>
                                                {meta}
                                            </span>
                                        )}
                                    </div>
                                    <div className="exp-rec-schedule">
                                        <span className="exp-rec-day">Día {template.diaDelMes} de cada mes</span>
                                        <small>
                                            Desde {dateLabel(template.desde)}
                                            {template.hasta ? ` · hasta ${dateLabel(template.hasta)}` : ''}
                                        </small>
                                    </div>
                                    <span className="exp-rec-amount">
                                        {amountLabel(baseAmount(lines), template.moneda)}
                                    </span>
                                    {canManage && (
                                        <div className="exp-rec-actions">
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline-secondary"
                                                className="exp-rec-action"
                                                disabled={busyId !== null}
                                                onClick={() => onEdit(template)}
                                            >
                                                Editar
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline-secondary"
                                                className="exp-rec-action"
                                                disabled={busyId !== null}
                                                onClick={() => toggle(template)}
                                            >
                                                {busy ? 'Guardando…' : template.activa ? 'Pausar' : 'Reactivar'}
                                            </Button>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                ) : null}
            </Modal.Body>
        </Modal>
    );
}
