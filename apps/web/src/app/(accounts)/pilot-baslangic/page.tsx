import Link from 'next/link';
import { AccessShell } from '@/features/accounts/access-shell';

const paths = [
  { title: 'Filo', steps: 'Araç ve sürücü kayıtlarını içe aktarın. Sefer kararını kaydedin, teslimattan sonra giderleri işleyin.', href: '/private-workspace?view=trust&section=portability', action: 'Güven Merkezi ve Excel aktarımı' },
  { title: 'Yükveren', steps: 'Şirket ve kabul kayıtlarını tamamlayın. Özel bir yük kaydı oluşturun ve planlamayı deneyin.', href: '/private-workspace?view=freight', action: 'Özel yük kayıtları' },
  { title: 'Solo', steps: 'Aracınızı ekleyin. İlk seferinizin tahmini ve gerçekleşen kârını karşılaştırın. Solo uygunluğunu abonelik ekranından kontrol edin.', href: '/private-workspace?view=company&billing=1', action: 'Abonelik ve uygunluk' },
] as const;

export default function PilotStartPage() {
  return <AccessShell title="Kapalı pilot başlangıcı" wide>
    <section className="private-panel organization-form" lang="tr">
      <h2>Tahmini kârı gerçekleşen kârla karşılaştırın</h2>
      <p>Tahmini seferden önce kaydedin. Teslimattan sonra gerçekleşen gelir ve giderlerle farkı inceleyin.</p>
      <ul>
        {paths.map(path => <li key={path.title}>
          <h3>{path.title}</h3>
          <p>{path.steps}</p>
          <Link href={path.href}>{path.action}</Link>
        </li>)}
      </ul>
      <div className="private-actions">
        <Link href="/accept-invitation">Ekip davetini kabul et</Link>
        <Link href="/onboarding">Davetli şirket kurulumu</Link>
        <Link href="/app/finance">Kurgusal verilerle kârlılık demosu</Link>
        <Link href={'/private-workspace?view=trust&section=requests&kind=PILOT_FEEDBACK'}>Pilot geri bildirimi</Link>
        <Link href="/private-workspace?view=pilot">Pilot karar kayıtları ve ölçümler</Link>
      </div>
    </section>
  </AccessShell>;
}
