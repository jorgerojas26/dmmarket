import { useDarkSelectStyles } from 'components/selectStyles';
import { useMemo } from 'react';

export function useExpenseSelectStyles() {
    const base = useDarkSelectStyles('form');
    return useMemo(
        () => ({
            ...base,
            control: (provided, state) => ({ ...base.control(provided, state), minHeight: 44, borderRadius: 8 }),
            singleValue: (provided) => ({ ...base.singleValue(provided), fontSize: '0.9rem' }),
            placeholder: (provided) => ({ ...base.placeholder(provided), fontSize: '0.9rem' }),
            input: (provided) => ({ ...base.input(provided), fontSize: '0.9rem' }),
        }),
        [base],
    );
}
