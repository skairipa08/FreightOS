import Link from 'next/link';
import { ArrowUpRight, ShieldCheck, Files, Building2, Database, Bug, History, Download } from 'lucide-react';
import Layout from '../legal/layout';
import { ServiceStatus } from './status';

export const metadata = {title:'Güven Merkezi', robots:{index:false,follow:false}};
const account='/private-workspace?view=trust&section=';
const topics = [
  [ShieldCheck,'Hesap güvenliği','Yeni tarayıcı ve yetki değişikliği uyarılarını inceleyin. Kritik yönetici işlemleri için iki aşamalı doğrulama ve bağımsız onay gerekir.',account+'security'],
  [Files,'Gizlilik ve izinler','Aydınlatma kayıtlarını, kabul ettiğiniz metinleri ve isteğe bağlı pazarlama izninizi yönetin. İzninizi dilediğiniz zaman geri alabilirsiniz.',account+'policies'],
  [Database,'Veri sahipliği','Şirket kayıtlarına erişim üyelik ve role bağlıdır. Kişisel dışa aktarım, ortak sefer dosyalarını kapsamaz. Veri sahipliği ve kullanım koşulları hukuki incelemededir.','/legal'],
  [Download,'Veri talepleri','Erişim, kişisel veri kopyası veya hesap kapatma talebinizi oturum açarak iletin. İnceleme sonucunu aynı ekrandan takip edin.',account+'requests&kind=EXPORT'],
  [Bug,'Güvenlik açığı bildirimi','Oturum açın ve etkilenen ekranı kısaca açıklayın. Parola, erişim anahtarı, kişisel veri veya gerçek sevkiyat bilgisi eklemeyin.',account+'requests&kind=VULNERABILITY'],
  [Building2,'Alt işleyenler','Doğrulanmış alt işleyen listesi henüz yayımlanmadı. Sağlayıcı izinleri ve veri aktarımı koşulları inceleme bekliyor.'],
  [History,'Değişiklik günlüğü','Aralık 2026 · Pilot sürüme belge geçmişi, manuel doğrulama, güvenlik uyarıları ve veri talebi takibi eklendi.'],
] as const;

export default function TrustPage(){
  return <Layout>
    <div className="law-banner"><div className="law-wrap">
      <span className="law-kicker">Pilot platform</span>
      <h1>Güven Merkezi</h1>
      <p>Hesabınızı koruyun, veri kullanımını inceleyin ve taleplerinizi takip edin.</p>
      <ServiceStatus/>
    </div></div>
    <div className="law-wrap law-index">
      <ul>{topics.map(([Icon,title,description,href])=>{
        const body=<><span className="law-symbol"><Icon size={23} aria-hidden/></span>
          <div><h2>{title}</h2><p>{description}</p></div></>;
        return <li key={title}>{href?<Link href={href}>{body}<ArrowUpRight className="law-arrow" aria-hidden/></Link>:
          <div style={{display:'flex',gap:20,padding:'21px 2px',alignItems:'center'}}>{body}</div>}</li>;
      })}</ul>
    </div>
  </Layout>;
}
