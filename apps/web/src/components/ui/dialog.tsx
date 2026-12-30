'use client';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {useRef,type ReactNode} from 'react';
import {motion,useReducedMotion} from 'motion/react';
import {useAccountLocale} from '@/features/accounts/i18n';
import {X} from 'lucide-react';
export function Dialog({open,onOpenChange,title,children,drawer=false,visibleTitle=false,className='',closeLabel,returnFocus}:{open:boolean;onOpenChange:(open:boolean)=>void;title:string;children:ReactNode;drawer?:boolean;visibleTitle?:boolean;className?:string;closeLabel?:string;returnFocus?:HTMLElement|null}){
 const {t}=useAccountLocale();
 const reduce=useReducedMotion();
 const opener=useRef<HTMLElement|null>(null);
 return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}><DialogPrimitive.Portal><DialogPrimitive.Overlay className="drawer-backdrop"/><DialogPrimitive.Content asChild aria-describedby={undefined}
 onOpenAutoFocus={()=>{opener.current=document.activeElement instanceof HTMLElement?document.activeElement:null}}
 onCloseAutoFocus={event=>{
   const target=returnFocus ?? opener.current;
   if(target?.isConnected){event.preventDefault();requestAnimationFrame(()=>target.focus({preventScroll:true}))}
 }}><motion.div className={`${drawer?'detail-drawer':'palette'} ${className}`} initial={reduce?false:{opacity:0,x:drawer?24:0,y:drawer?0:-8}} animate={{opacity:1,x:0,y:0}} transition={{duration:reduce?0:0.2}}><DialogPrimitive.Title className={visibleTitle ? 'dialog-title' : 'sr-only'}>{title}</DialogPrimitive.Title><DialogPrimitive.Close className="close" aria-label={closeLabel ?? t.close}><X size={20}/></DialogPrimitive.Close>{children}</motion.div></DialogPrimitive.Content></DialogPrimitive.Portal></DialogPrimitive.Root>;
}
