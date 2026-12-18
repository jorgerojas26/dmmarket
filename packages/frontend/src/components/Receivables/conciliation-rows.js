export const bankOf = (row) =>
    row.evidence ||
    (row.referenceFound
        ? {
              date: row.referenceFound.date,
              reference: row.referenceFound.reference,
              amount: row.referenceFound.amount,
              currency: row.referenceFound.currency,
          }
        : null);

export const conciliationRows = (run) =>
    run.data
        .filter((row) => row.result === 'VERIFIED' || (row.date >= run.run.from && row.date <= run.run.to))
        .sort((left, right) => Number(right.result === 'VERIFIED') - Number(left.result === 'VERIFIED'));

export const referenceOf = (value) =>
    String(value ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^0-9A-Z]/g, '');

export const suffixLength = (value, reference) => {
    const raw = String(value ?? '');
    const target = referenceOf(reference);
    if (target.length < 4 || !referenceOf(raw).endsWith(target) || referenceOf(raw).length <= target.length) return 0;
    let matched = 0;
    for (let index = raw.length - 1; index >= 0; index -= 1) {
        if (/[0-9A-Za-z]/.test(raw[index])) matched += 1;
        if (matched === target.length) return raw.length - index;
    }
    return 0;
};

export const comparisonOf = (row, bank) => {
    const abono = referenceOf(row.reference);
    const banco = referenceOf(bank?.reference);
    const reference = Boolean(abono.length >= 4 && banco && banco.endsWith(abono));
    return {
        reference,
        partial: reference && banco.length > abono.length,
        referenceDiffers: Boolean(bank) && !reference,
        amountDiffers: Boolean(bank) && Number(row.amount) !== Number(bank.amount),
    };
};
