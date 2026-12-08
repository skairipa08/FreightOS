import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = { title: 'FreightOS — European freight intelligence', description: 'A clearer operating picture for European road freight. Early access demo.' };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en" data-scroll-behavior="smooth"><body>{children}</body></html>; }
