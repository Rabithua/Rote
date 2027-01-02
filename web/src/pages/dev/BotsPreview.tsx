import { Navigate } from 'react-router-dom';

export default function BotsPreview() {
  return <Navigate to="/explore?botMock=digest" replace />;
}
