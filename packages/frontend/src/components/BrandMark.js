const SHAPES = {
    circle: <circle cx="12" cy="12" r="9" />,
    square: <rect x="3.5" y="3.5" width="17" height="17" rx="3.5" />,
    triangle: <path d="M12 3.2 21.2 20.4H2.8z" />,
    diamond: <path d="M12 2.4 21.6 12 12 21.6 2.4 12z" />,
    hexagon: <path d="M12 2.4 20.3 7.2v9.6L12 21.6 3.7 16.8V7.2z" />,
};

export default function BrandMark({ mark = 'circle', size = 16, className = '' }) {
    return (
        <svg
            className={`brand-mark${className ? ` ${className}` : ''}`}
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
            focusable="false"
        >
            {SHAPES[mark] || SHAPES.circle}
        </svg>
    );
}
