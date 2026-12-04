import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import { currentIdentity } from './identity';

pdfMake.vfs = pdfFonts.pdfMake.vfs;

export function reportHeader() {
    const { legalName, address, taxId, name } = currentIdentity();
    return [
        { text: legalName || name, style: 'header' },
        address && { text: address, style: 'header' },
        taxId && { text: `R.I.F.: ${taxId}`, style: 'header' },
    ].filter(Boolean);
}

export function reportPdf(docDef) {
    const { code, name, legalName } = currentIdentity();
    return pdfMake.createPdf({
        ...docDef,
        info: docDef.info || { title: `${code} · ${name}`, author: legalName || name },
        footer:
            docDef.footer ||
            ((page, pages) => ({
                margin: [30, 8, 30, 0],
                columns: [
                    { text: `${code} · ${name}`, fontSize: 7, color: '#666666' },
                    { text: `${page} de ${pages}`, alignment: 'right', fontSize: 7, color: '#666666' },
                ],
            })),
    });
}
