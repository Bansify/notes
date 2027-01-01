import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Mic, Square, X } from 'lucide-react';
import { BACKDROP_TRANSITION, SPRING_BOUNCY, SPRING_SNAPPY, spawnRipple } from '../motion';
import { ScallopedBadge } from './ScallopedBadge';

interface VoiceRecorderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveVoiceMemo: (transcript: string, durationSec: number) => void;
}

export const VoiceRecorderModal: React.FC<VoiceRecorderModalProps> = ({
  isOpen,
  onClose,
  onSaveVoiceMemo,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const recognitionRef = useRef<{ start: () => void; stop: () => void } | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
      webkitSpeechRecognition?: new () => {
        continuous: boolean;
        interimResults: boolean;
        lang: string;
        onresult: ((e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onerror: (() => void) | null;
        start: () => void;
        stop: () => void;
      };
    };
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    setSpeechSupported(true);
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-IN';
    recognition.onresult = (event) => {
      let combined = '';
      for (let i = 0; i < event.results.length; i += 1) {
        combined += `${event.results[i][0].transcript} `;
      }
      setTranscript(combined.trim());
    };
    recognition.onerror = () => setIsRecording(false);
    recognitionRef.current = recognition;
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setIsRecording(false);
      setDurationSec(0);
      setTranscript('');
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => setDurationSec((prev) => prev + 1), 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const toggleRecording = () => {
    if (isRecording) {
      setIsRecording(false);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    } else {
      try {
        // Start first: flipping the flag before this succeeds left the sheet
        // showing "recording" with a running timer when the mic never opened.
        recognitionRef.current?.start();
        setDurationSec(0);
        setIsRecording(true);
      } catch (err) {
        setIsRecording(false);
        setDurationSec(0);
        console.error('voice_recorder_start_failed', err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleSave = () => {
    const clean = transcript.trim();
    if (!clean) {
      onClose();
      return;
    }
    onSaveVoiceMemo(clean, Math.max(durationSec, 1));
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="voice-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={BACKDROP_TRANSITION}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="voice-modal-title"
        >
          <motion.div
            key="voice-modal-card"
            initial={{ opacity: 0, scale: 0.9, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.93, y: 8, transition: { duration: 0.14 } }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-[28px] bg-light-surface-container-low dark:bg-dark-surface-container p-5 text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant/50 dark:border-dark-outline-variant/50 shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="relative w-9 h-9 flex items-center justify-center shrink-0">
                  <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
                  <Mic className="relative z-10 w-4 h-4 text-on-card-purple" />
                </span>
                <div>
                  <h2 id="voice-modal-title" className="text-[15px] font-semibold">
                    Voice note
                  </h2>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {speechSupported ? 'Tap mic to dictate' : 'Speech unavailable - type below'}
                  </p>
                </div>
              </div>
              <motion.button
                type="button"
                whileTap={{ scale: 0.86 }}
                onClick={onClose}
                aria-label="Close voice recorder"
                className="w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high cursor-pointer"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            <div className="rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high p-5 flex flex-col items-center gap-3">
              <div className="relative flex items-center justify-center">
                {isRecording && (
                  <>
                    <span
                      aria-hidden="true"
                      className="voice-pulse-ring absolute inset-0 rounded-full bg-card-rose/55"
                    />
                    <span
                      aria-hidden="true"
                      className="voice-pulse-ring-delayed absolute inset-0 rounded-full bg-card-rose/40"
                    />
                  </>
                )}
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.06 }}
                  whileTap={{ scale: 0.9 }}
                  transition={SPRING_BOUNCY}
                  onClick={toggleRecording}
                  aria-label={isRecording ? 'Stop recording' : 'Start recording'}
                  className={`relative z-10 w-14 h-14 rounded-full flex items-center justify-center transition-colors duration-200 cursor-pointer shadow-sm ${
                    isRecording
                      ? 'bg-card-rose text-on-card-rose'
                      : 'bg-card-mint text-on-card-mint'
                  }`}
                >
                  {isRecording ? (
                    <Square className="w-5 h-5 fill-current" />
                  ) : (
                    <Mic className="w-6 h-6" />
                  )}
                </motion.button>
              </div>
              <span className="font-mono text-xs tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                00:{durationSec.toString().padStart(2, '0')} · {isRecording ? 'Listening…' : 'Ready'}
              </span>
            </div>

            <textarea
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Transcript appears here..."
              className="w-full rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-low p-3 text-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline border border-light-outline-variant/40 dark:border-dark-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-light-primary dark:focus:ring-dark-primary transition-shadow"
            />

            <div className="flex items-center justify-end gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onPointerDown={spawnRipple}
                onClick={onClose}
                className="m3-ripple px-4 py-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high text-xs font-semibold cursor-pointer"
              >
                Cancel
              </motion.button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.94 }}
                onPointerDown={spawnRipple}
                onClick={handleSave}
                disabled={!transcript.trim()}
                className="m3-ripple px-4 py-2 rounded-full bg-card-mint text-on-card-mint text-xs font-semibold disabled:opacity-45 cursor-pointer"
              >
                Attach
              </motion.button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
