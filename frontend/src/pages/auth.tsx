import { AuthView } from '@neondatabase/neon-js/auth/react/ui';
import { useParams } from 'react-router-dom';

export function Auth() {
  const { pathname } = useParams();
  return (
    <div className="auth-page">
      <AuthView pathname={pathname} />
    </div>
  );
}
