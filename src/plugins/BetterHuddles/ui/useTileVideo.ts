import { useHuddleUi } from './context.ts';
import { coverGaps } from './stageMedia.ts';

interface TileVideoOptions {
  preview?: boolean;
  /** Runs while the video still has its last picture, just before it goes. */
  onGone?: (video: HTMLVideoElement) => void;
}

export function useTileVideo(tileId: number, { preview = false, onGone }: TileVideoOptions = {}) {
  const { call, automaticPip } = useHuddleUi();
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const onGoneRef = React.useRef(onGone);
  onGoneRef.current = onGone;
  React.useLayoutEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    const gone = () => onGoneRef.current?.(element);
    const stop = coverGaps(element, () => call.state.get().reconnecting, gone);
    return () => {
      gone();
      stop();
    };
  }, [call]);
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
      // Nothing for a moment while reconnecting; the last picture stays.
      if (stream && element.srcObject !== stream) element.srcObject = stream;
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
