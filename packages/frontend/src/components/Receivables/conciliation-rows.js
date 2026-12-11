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
