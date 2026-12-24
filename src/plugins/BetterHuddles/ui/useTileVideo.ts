import { useHuddleUi } from './context.ts';

export function useTileVideo(tileId: number, preview = false) {
  const { call, automaticPip } = useHuddleUi();
  const videoRef = React.useRef<HTMLVideoElement>(null);
  React.useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    // Chime binds one element per tile. Secondary views share its stream.
    if (!preview && !automaticPip) {
      call.bindTile(tileId, element);
      return () => call.unbindTile(tileId);
    }
    const attach = () => {
      const stream = call.tileStream(tileId);
      if (element.srcObject !== stream) element.srcObject = stream;
    };
    attach();
    const timer = setInterval(attach, 1_000);
    return () => {
      clearInterval(timer);
      element.srcObject = null;
    };
  }, [call, tileId, preview, automaticPip]);
  return videoRef;
}
