import type {ComponentPropsWithRef} from 'react';
import {cn} from '@/lib/utils';
export function Button({className,type='button',...props}:ComponentPropsWithRef<'button'>){return <button type={type} className={cn('button inline-flex items-center justify-center gap-2',className)} {...props}/>}
