import Button from 'react-bootstrap/Button';
import { monthLabel, shiftMonth } from './format';

export default function MonthStepper({ mes, onChange }) {
    return (
        <div className="exp-month-stepper">
            <Button
                size="sm"
                variant="outline-secondary"
                aria-label="Mes anterior"
                onClick={() => onChange(shiftMonth(mes, -1))}
            >
                ‹
            </Button>
            <span className="exp-month-label" aria-live="polite">
                {monthLabel(mes)}
            </span>
            <Button
                size="sm"
                variant="outline-secondary"
                aria-label="Mes siguiente"
                onClick={() => onChange(shiftMonth(mes, 1))}
            >
                ›
            </Button>
        </div>
    );
}
