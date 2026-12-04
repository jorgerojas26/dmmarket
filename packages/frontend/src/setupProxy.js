const { createProxyMiddleware } = require('http-proxy-middleware');

module.exports = (app) => {
    const target = process.env.DMMARKET_API_URL;
    if (!target) throw new Error('Falta DMMARKET_API_URL. Inicia el ambiente con bun run dev desde la raíz.');
    const backendHost = new URL(target).host;
    const stopped = (req, res, next) => {
        if (req.headers.host === backendHost) {
            return res.status(503).json({ message: 'Backend detenido. Inícialo desde su panel de desarrollo.' });
        }
        next();
    };
    const proxy = createProxyMiddleware({ target, changeOrigin: true });
    app.use('/api', stopped, proxy);
    app.use('/identity.json', stopped, proxy);
};
