import { formatElapsed } from './callText.ts';

export function ElapsedTime({ connectedAt }: { connectedAt: number }) {
  const [now, setNow] = React.useState(Date.now);
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return formatElapsed((now - connectedAt) / 1000);
}
