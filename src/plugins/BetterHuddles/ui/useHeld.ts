/** True while `on`, and for `ms` after it goes off. */
export function useHeld(on: boolean, ms: number): boolean {
  const [held, setHeld] = React.useState(on);
  React.useEffect(() => {
    if (on) return setHeld(true);
    if (!held) return;
    const timer = setTimeout(() => setHeld(false), ms);
    return () => clearTimeout(timer);
  }, [on, ms, held]);
  return on || held;
}
