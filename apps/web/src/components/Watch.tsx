import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import film from "../../../../docs/demo/first-print.mp4";
import poster from "../../../../docs/demo/poster.png";
import { REPO_URL } from "../config";
import { opensElsewhere } from "../links";
import { Ext } from "./ui";

/** The address that opens the page with the player. README.md and docs/DEMO.md link to it. */
const HERE = "#watch";

/** The triangle that means "play". */
const Triangle = () => (
  <svg viewBox="0 0 12 14" aria-hidden="true">
    <path d="M0 0v14l12-7z" />
  </svg>
);

/** The player lies over the page and goes away once it is closed, so the sound stops too. */
function Player({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  // A browser plays no sound on a page that nobody has clicked on yet, such as one opened with
  // this address. Then the picture stands still until someone presses the button on it.
  const [still, setStill] = useState(false);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    void video.current?.play().catch(() => setStill(true));
  }, []);
  const close = () => dialog.current?.close();
  return (
    // A click beside the player lands on the dialog itself.
    <dialog
      ref={dialog}
      className="film"
      aria-label="Demo video"
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <button type="button" className="button button-small film-close" onClick={close}>
        Close
      </button>
      <div className="film-screen">
        <video
          ref={video}
          src={film}
          poster={poster}
          aria-label="First Print in under two minutes"
          controls
          playsInline
          onPlay={() => setStill(false)}
        />
        {still && (
          <button
            type="button"
            className="film-play"
            aria-label="Play"
            onClick={() => void video.current?.play().catch(() => {})}
          >
            <Triangle />
          </button>
        )}
      </div>
      <p className="film-links">
        <Ext href={`${REPO_URL}/blob/main/docs/DEMO.md`}>Check each scene yourself</Ext>
      </p>
    </dialog>
  );
}

/**
 * Plays the demo video over the page. Nothing of it loads before the click. `quiet` makes it a plain
 * link, beside a button that matters more.
 */
export function Watch({ quiet }: { quiet?: boolean }) {
  const [playing, setPlaying] = useState(() => window.location.hash === HERE);
  function play(e: MouseEvent) {
    if (opensElsewhere(e)) return;
    e.preventDefault();
    setPlaying(true);
  }
  return (
    <>
      <a
        id="watch"
        className={quiet ? "watch" : "button button-line watch"}
        href={HERE}
        aria-haspopup="dialog"
        onClick={play}
      >
        <Triangle />
        Watch the demo <span className="watch-time">1:46</span>
      </a>
      {playing && createPortal(<Player onClose={() => setPlaying(false)} />, document.body)}
    </>
  );
}
