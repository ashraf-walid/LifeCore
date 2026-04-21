'use client';

export default function OfflinePage() {
  return (
    <div style={{ textAlign: 'center', padding: '50px' }}>
      <h1>أنت غير متصل بالإنترنت</h1>
      <p>يبدو أنك تحاول الوصول لصفحة لم تقم بزيارتها من قبل وأنت خارج التغطية.</p>
      <button onClick={() => window.location.reload()}>إعادة المحاولة</button>
    </div>
  );
}