import React, { useEffect, useRef, useState } from 'react';
import { ScallopedBadge } from './ScallopedBadge';

interface VoiceRecorderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveVoiceMemo: (transcript: string, durationSec: number) => void;
}

const SAMPLE_VOICE_PROMPTS = [
  'Ship Bansify Notes v1.1 with offline AES-256 vault sync and pastel Bento cards.',
  'Pick up Chikmagalur cold brew beans, oat milk, and fresh mint before 9:30 am.',
  'Verify PKCE SHA-256 token challenge on accounts.bansify.com before release.',
];

export const VoiceRecorderModal: React.FC<VoiceRecorderModalProps> = ({
  isOpen,
  onClose,
  onSaveVoiceMemo,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [speechSupported, setSpeechSupported] = useState(false);
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      setSpeechSupported(true);
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-IN';

      recognition.onresult = (event: any) => {
        let combined = '';
        for (let i = 0; i < event.results.length; i++) {
          combined += event.results[i][0].transcript + ' ';
        }
        setTranscript(combined.trim());
      };

      recognition.onerror = () => {
        setIsRecording(false);
      };

      recognitionRef.current = recognition;
    }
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
      return;
    }
  }, [isOpen]);

  useEffect(() => {
    let timer: number | undefined;
    if (isRecording) {
      timer = window.setInterval(() => {
        setDurationSec((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording]);

  if (!isOpen) return null;

  const toggleRecording = () => {
    if (isRecording) {
      setIsRecording(false);
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    } else {
      setIsRecording(true);
      if (speechSupported && recognitionRef.current) {
        try {
          recognitionRef.current.start();
        } catch {
          // ignore if already started
        }
      } else if (!transcript) {
        const randomSample =
          SAMPLE_VOICE_PROMPTS[
            Math.floor(Math.random() * SAMPLE_VOICE_PROMPTS.length)
          ];
        setTranscript(randomSample);
      }
    }
  };

  const handleSave = () => {
    const finalTranscript =
      transcript.trim() ||
      'Voice memo captured in Bansify Notes.';
    onSaveVoiceMemo(finalTranscript, Math.max(durationSec, 3));
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-modal-title"
    >
      <div className="relative w-full max-w-md rounded-[28px] bg-light-surface-container-low dark:bg-dark-surface-container p-6 text-light-on-surface dark:text-dark-on-surface border border-light-outline-variant/40 dark:border-dark-outline-variant/50 shadow-2xl overflow-hidden">
        <ScallopedBadge
          variant="watermark"
          className="absolute -top-8 -right-8 w-40 h-40 text-card-purple opacity-10"
        />

        <div className="relative z-10 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="relative w-10 h-10 flex items-center justify-center">
                <ScallopedBadge className="absolute inset-0 w-full h-full text-card-purple" />
                <span className="material-symbols-outlined icon-md text-on-card-purple relative z-10">
                  mic
                </span>
              </div>
              <div>
                <h2
                  id="voice-modal-title"
                  className="font-headline text-lg font-medium"
                >
                  Voice Note Dictation
                </h2>
                <p className="font-body text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {speechSupported
                    ? 'Live speech-to-text active'
                    : 'Tap microphone or type quick voice transcript'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close voice recorder"
              className="w-9 h-9 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high flex items-center justify-center text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface"
            >
              <span className="material-symbols-outlined icon-sm">close</span>
            </button>
          </div>

          {/* Visualizer & Timer */}
          <div className="rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-high p-4 flex flex-col items-center justify-center gap-3">
            <button
              type="button"
              onClick={toggleRecording}
              className={`w-16 h-16 rounded-full flex items-center justify-center transition-transform cursor-pointer ${
                isRecording
                  ? 'bg-card-rose text-on-card-rose scale-105 ring-4 ring-card-rose/30'
                  : 'bg-card-mint text-on-card-mint hover:scale-105'
              }`}
            >
              <span className="material-symbols-outlined icon-lg">
                {isRecording ? 'stop' : 'mic'}
              </span>
            </button>

            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-semibold tabular-nums">
                00:{durationSec.toString().padStart(2, '0')}
              </span>
              <span className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                • {isRecording ? 'Listening...' : 'Tap mic to dictate'}
              </span>
            </div>
          </div>

          {/* Editable Transcript */}
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="voice-transcript-input"
              className="font-label text-xs font-semibold text-light-on-surface-variant dark:text-dark-on-surface-variant"
            >
              Transcript
            </label>
            <textarea
              id="voice-transcript-input"
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Speak into your microphone or type your voice note..."
              className="w-full rounded-2xl bg-light-surface-container dark:bg-dark-surface-container-low p-3 font-body text-sm text-light-on-surface dark:text-dark-on-surface placeholder:text-light-outline dark:placeholder:text-dark-outline border border-light-outline-variant/40 dark:border-dark-outline-variant/40 focus:outline-none focus:ring-2 focus:ring-card-purple"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high font-label text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-full bg-card-mint text-on-card-mint font-label text-xs font-semibold cursor-pointer hover:opacity-95"
            >
              Attach to Note
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
