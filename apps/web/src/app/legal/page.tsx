import { Library } from './library';

export const metadata = { title: 'Yasal belgeler · FreightOS' };
export default function Legal() {
  return <>
    <div className="law-banner">
      <div className="law-wrap">
        <p className="law-kicker">Türkiye pilotu</p>
        <h1>Yasal belgeler</h1>
        <p>Hizmet koşullarını ve verilerinizi nasıl işlediğimizi inceleyin.</p>
        <div className="law-status"><strong>İnceleme taslağı</strong> Bu metinler henüz yürürlükte değil.</div>
      </div>
    </div>
    <Library />
  </>;
}
