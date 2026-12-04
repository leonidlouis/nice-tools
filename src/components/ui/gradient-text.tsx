import type { CSSProperties, ReactNode } from 'react';
import './gradient-text.css';

interface GradientTextProps {
    children: ReactNode;
    className?: string;
    colors?: string[];
    /** Seconds for one sweep across the gradient; the sweep then reverses. */
    animationSpeed?: number;
}

export default function GradientText({
    children,
    className = '',
    colors = ['#5227FF', '#FF9FFC', '#B19EEF'],
    animationSpeed = 8
}: GradientTextProps) {
    const style = {
        backgroundImage: `linear-gradient(to right, ${[...colors, colors[0]].join(', ')})`,
        animationDuration: `${animationSpeed}s`
    } satisfies CSSProperties;

    return (
        <span className={`animated-gradient-text ${className}`}>
            <span className="text-content" style={style}>
                {children}
            </span>
        </span>
    );
}
