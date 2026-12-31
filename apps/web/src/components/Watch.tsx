import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { REPO_URL, VIDEO_ID, VIDEO_URL } from "../config";
import { opensElsewhere } from "../links";
import { Ext } from "./ui";

/** `rel=0` keeps other channels' videos off the end screen. */
const PLAYER = `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&playsinline=1&rel=0`;

/** The player lies over the page and goes away once it is closed, so the sound stops too. */
function Player({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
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
      <iframe
        src={PLAYER}
        title="First Print in 90 seconds"
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
      />
      <p className="film-links">
        <Ext href={`${REPO_URL}/blob/main/docs/DEMO.md`}>Check each scene yourself</Ext>
        <Ext href={VIDEO_URL}>Watch on YouTube</Ext>
      </p>
    </dialog>
  );
}

/**
 * Plays the demo video over the page. Nothing loads from YouTube before the click. `quiet` makes it
 * a plain link, beside a button that matters more.
 */
export function Watch({ quiet }: { quiet?: boolean }) {
  const [playing, setPlaying] = useState(false);
  function play(e: MouseEvent) {
    if (opensElsewhere(e)) return;
    e.preventDefault();
    setPlaying(true);
  }
  return (
    <>
      <a
        className={quiet ? "watch" : "button button-line watch"}
        href={VIDEO_URL}
        aria-haspopup="dialog"
        onClick={play}
      >
        <svg viewBox="0 0 12 14" aria-hidden="true">
          <path d="M0 0v14l12-7z" />
        </svg>
        Watch the demo <span className="watch-time">1:30</span>
      </a>
      {playing && createPortal(<Player onClose={() => setPlaying(false)} />, document.body)}
    </>
  );
}
