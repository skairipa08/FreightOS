import type {ButtonHTMLAttributes} from 'react';
import {cn} from '@/lib/utils';
export function Button({className,...props}:ButtonHTMLAttributes<HTMLButtonElement>){return <button className={cn('button inline-flex items-center justify-center gap-2',className)} {...props}/>}
