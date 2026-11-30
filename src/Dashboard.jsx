import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArrowLeft, ArrowRight, BookOpen, Bookmark, Check, Compass, Feather,
  FileAudio, FileText, Heart, Home, ImagePlus, LogOut, Mic, MessageCircle,
  Play, Plus, Search, Send, Settings, ShieldCheck, Trash2, Users, X,
} from "lucide-react";
import { ApiError, contributionApi, learningApi, storyApi } from "./api.js";
import { dashboardText } from "./dashboardI18n.js";
import "./Dashboard.css";

const CATEGORY_IDS = [
  "pottery", "traditional-cooking", "agriculture", "weaving", "handicrafts",
  "cultural-practices", "folklore", "other",
];
const FIELD_IDS = ["materials", "tools", "preparation", "steps", "tips", "mistakes", "safety", "regionalVariations"];
const SPEECH_LANG = { en: "en-IN", kn: "kn-IN", hi: "hi-IN" };

function speechErrorMessage(error, t) {
  const messages = {
    "insecure-context": t.voiceInsecure,
    unsupported: t.voiceUnsupported,
    "permission-denied": t.voicePermissionDenied,
    "no-speech": t.voiceNoSpeech,
    "audio-capture": t.voiceCapture,
    network: t.voiceNetwork,
    "language-not-supported": t.voiceLanguage,
    aborted: t.voiceAborted,
    "start-failed": t.voiceStartFailed,
  };
  return `${messages[error] || t.voiceUnavailable} ${t.voiceFallbackHint}`;
}

function recorderErrorMessage(error, t) {
  if (error?.code === "INSECURE_CONTEXT") return t.microphoneInsecure;
  if (error?.code === "MICROPHONE_UNSUPPORTED") return t.microphoneUnsupported;
  if (["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(error?.name)) return t.microphonePermissionDenied;
  if (["NotFoundError", "DevicesNotFoundError"].includes(error?.name)) return t.microphoneNotFound;
  if (["NotReadableError", "TrackStartError", "AbortError"].includes(error?.name)) return t.microphoneBusy;
  return t.recordingFailed;
}

function messageFor(error, t) {
  const messages = {
    SERVICE_UNAVAILABLE: t.apiUnavailable,
    INVALID_SERVER_RESPONSE: t.apiUnavailable,
    INVALID_UPLOAD: t.invalidUpload,
    FILE_TOO_LARGE: t.invalidUpload,
    UNSUPPORTED_IMAGE: t.invalidUpload,
    UNSUPPORTED_AUDIO: t.invalidUpload,
    INVALID_IDENTIFIER: t.invalidIdentifier,
    INVALID_PASSWORD: t.invalidPassword,
    INVALID_NAME: t.invalidName,
    INVALID_TITLE: t.invalidTitle,
    ACCOUNT_EXISTS: t.accountExists,
    INVALID_CREDENTIALS: t.authInvalid,
    CONSENT_REQUIRED: t.consentRequired,
    PUBLISH_CONSENT_REQUIRED: t.publishRequired,
    STORY_CONSENT_REQUIRED: t.consentRequired,
    AI_UNAVAILABLE: t.aiUnavailable,
    AI_INVALID_RESPONSE: t.aiUnavailable,
  };
  return messages[error?.code] || t.genericError;
}

function useAudioRecorder() {
  const [recording, setRecording] = useState(false);
  const [blob, setBlob] = useState(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [error, setError] = useState(null);
  const recorder = useRef(null);
  const stream = useRef(null);
  const chunks = useRef([]);

  useEffect(() => {
    if (!blob) {
      setPreviewUrl("");
      return undefined;
    }
    const url = URL.createObjectURL(blob);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);

  const stop = useCallback(() => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    else stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const start = useCallback(async () => {
    if (!window.isSecureContext) throw new ApiError("INSECURE_CONTEXT");
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new ApiError("MICROPHONE_UNSUPPORTED");
    setBlob(null);
    setError(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks.current = [];
      const audio = new Audio();
      const recorderOptions = ["audio/mp4", "audio/webm", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"]
        .find((type) => window.MediaRecorder.isTypeSupported?.(type) && audio.canPlayType(type));
      const activeRecorder = new window.MediaRecorder(
        stream.current,
        recorderOptions ? { mimeType: recorderOptions } : undefined,
      );
      recorder.current = activeRecorder;
      activeRecorder.ondataavailable = (event) => {
        if (event.data.size) chunks.current.push(event.data);
      };
      activeRecorder.onstop = () => {
        const type = activeRecorder.mimeType || chunks.current[0]?.type || "audio/webm";
        if (chunks.current.length) setBlob(new Blob(chunks.current, { type }));
        stream.current?.getTracks().forEach((track) => track.stop());
        stream.current = null;
        recorder.current = null;
        setRecording(false);
      };
      activeRecorder.onerror = () => {
        setError(new ApiError("RECORDING_FAILED"));
        stream.current?.getTracks().forEach((track) => track.stop());
        stream.current = null;
        recorder.current = null;
        setRecording(false);
      };
      activeRecorder.start();
      setRecording(true);
    } catch (error) {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      recorder.current = null;
      throw error;
    }
  }, []);

  useEffect(() => () => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);

  return { recording, blob, previewUrl, error, start, stop, clear: () => setBlob(null) };
}

function PageTitle({ title, description, action }) {
  return (
    <div className="rd-page-title">
      <div>
        <p className="rd-eyebrow">REROOT · OLD ROOTS, NEW BEGINNINGS</p>
        <h1>{title}</h1>
        {description && <p className="rd-description">{description}</p>}
      </div>
      {action}
    </div>
  );
}

function EmptyState({ icon: Icon = BookOpen, children }) {
  return <div className="rd-empty"><Icon size={28} aria-hidden="true" /><p>{children}</p></div>;
}

function ErrorMessage({ children }) {
  return children ? <p className="rd-error" role="alert">{children}</p> : null;
}

function Loading({ label }) {
  return <div className="rd-loading" role="status">{label}</div>;
}

const CATEGORY_KEYWORDS = [
  ["pottery", ["pottery", "potter", "clay", "ಮಡಿಕೆ", "ಮಣ್ಣಿನ", "ಕುಂಭಾರ", "मिट्टी", "कुम्हार", "बर्तन"]],
  ["traditional-cooking", ["traditional cooking", "cooking", "cook", "recipe", "food", "ಅಡುಗೆ", "ಅನ್ನ", "ಸಾರು", "खाना", "रसोई", "पकवान"]],
  ["agriculture", ["agriculture", "farming", "farm", "crop", "ಕೃಷಿ", "ಬೆಳೆ", "खेती", "किसानी"]],
  ["weaving", ["weaving", "weave", "loom", "ನೇಯ್ಗೆ", "ಮಗ್ಗ", "बुनाई", "करघा"]],
  ["handicrafts", ["handicraft", "craft", "handmade", "ಕರಕುಶಲ", "ಕೈಕೆಲಸ", "हस्तशिल्प", "कारीगरी"]],
  ["cultural-practices", ["cultural practice", "ritual", "festival", "tradition", "ಸಂಸ್ಕೃತಿ", "ಆಚರಣೆ", "ಪದ್ಧತಿ", "संस्कृति", "परंपरा", "रीति"]],
  ["folklore", ["folklore", "folk tale", "legend", "ಜನಪದ", "ಜನಪದ ಕಥೆ", "लोककथा", "किस्सा"]],
];

function inferCategory(text) {
  const normalized = text.toLocaleLowerCase();
  return CATEGORY_KEYWORDS.find(([, keywords]) => keywords.some((keyword) => normalized.includes(keyword)))?.[0] || null;
}

function ConversationMessage({ message, t, onListen }) {
  const assistant = message.role === "assistant";
  return (
    <article className={`rd-conversation-message ${assistant ? "rd-conversation-assistant" : "rd-conversation-contributor"}`}>
      <div className="rd-conversation-speaker">{assistant ? t.conversationAssistant : t.conversationYou}</div>
      <p>{message.text}</p>
      {assistant && <button type="button" className="rd-text-button" onClick={() => onListen(message.text)}><Play size={15} />{t.conversationListen}</button>}
    </article>
  );
}

function ContributionMedia({ current, form, t, recorder, audioRef, photoRef, busy, onRecordStart, onRecordStop, onSaveRecording, onUpload, onDelete }) {
  const audioMedia = current?.media?.filter((item) => item.kind === "audio") || [];
  const imageMedia = current?.media?.filter((item) => item.kind === "image") || [];
  return (
    <>
      <div className="rd-panel rd-form-panel">
        <h2>{t.voice}</h2>
        <p className="rd-muted">{t.voiceNote}</p>
        <div className="rd-button-row">
          {!recorder.recording
            ? <button type="button" className="rd-button rd-button-secondary" onClick={onRecordStart} disabled={busy}><Mic size={19} />{t.record}</button>
            : <button type="button" className="rd-button rd-button-danger" onClick={onRecordStop}><X size={18} />{t.stop}</button>}
          {recorder.recording && <span className="rd-live"><span />{t.recording}</span>}
        </div>
        {recorder.blob && <>
          <audio controls src={recorder.previewUrl}>{t.audioPlaybackUnavailable}</audio>
          <button type="button" className="rd-button rd-button-primary" onClick={onSaveRecording} disabled={!current || busy}>{t.saveRecording}</button>
        </>}
        {!current && <p className="rd-muted">{t.conversationAttachAfterTitle}</p>}
        {audioMedia.map((item) => (
          <div className="rd-media-row" key={item.id}><audio controls src={item.url} /><button type="button" className="rd-icon-button rd-danger" aria-label={t.delete} onClick={() => void onDelete(item)}><Trash2 size={17} /></button></div>
        ))}
        <label className={`rd-upload-button${!current || busy ? " rd-upload-disabled" : ""}`}><FileAudio size={19} />{t.uploadAudio}
          <input ref={audioRef} type="file" accept="audio/*" disabled={!current || busy} onChange={(event) => {
            if (event.target.files?.[0]) void onUpload(event.target.files[0], "audio");
            event.target.value = "";
          }} />
        </label>
      </div>
      <div className="rd-panel rd-form-panel">
        <h2>{t.uploadPhoto}</h2>
        <label className={`rd-upload-button${!current || busy ? " rd-upload-disabled" : ""}`}><ImagePlus size={19} />{t.uploadPhoto}
          <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={!current || busy} onChange={(event) => {
            if (event.target.files?.[0]) void onUpload(event.target.files[0], "image");
            event.target.value = "";
          }} />
        </label>
        {!current && <p className="rd-muted">{t.conversationAttachAfterTitle}</p>}
        <div className="rd-photo-grid">
          {imageMedia.map((item) => (
            <figure key={item.id}><img src={item.url} alt={form.title || t.uploadPhoto} /><button type="button" className="rd-icon-button rd-danger" aria-label={t.delete} onClick={() => void onDelete(item)}><Trash2 size={17} /></button></figure>
          ))}
        </div>
      </div>
    </>
  );
}

function SpeechStatus({ state, interim, t }) {
  const label = {
    listening: t.voiceListening,
    processing: t.voiceProcessing,
    stopped: t.voiceStopped,
  }[state];
  return (
    <p className="rd-voice-status" role="status" aria-live="polite">
      {label}{interim ? ` · ${interim}` : ""}
    </p>
  );
}

function HomePage({ user, t, go }) {
  return (
    <section className="rd-content">
      <div className="rd-welcome-card">
        <div>
          <p className="rd-eyebrow">{user.role === "contributor" ? t.roleContributor : t.roleLearner}</p>
          <h1>{user.role === "contributor" ? t.welcome : t.learnerWelcome}</h1>
          <p>{user.role === "contributor" ? t.contributorHome : t.learnerHome}</p>
          <button className="rd-button rd-button-primary" onClick={() => go(user.role === "contributor" ? "share" : "discover")}>
            {user.role === "contributor" ? t.newContribution : t.browseKnowledge}<ArrowRight size={18} />
          </button>
        </div>
        <div className="rd-welcome-mark" aria-hidden="true"><Feather size={46} strokeWidth={1.4} /></div>
      </div>
      <div className="rd-home-grid">
        <button className="rd-home-tile" onClick={() => go(user.role === "contributor" ? "contributions" : "learning")}>
          <Archive size={22} /><span>{user.role === "contributor" ? t.contributions : t.learning}</span><ArrowRight size={18} />
        </button>
        <button className="rd-home-tile" onClick={() => go(user.role === "contributor" ? "creations" : "stories")}>
          <Users size={22} /><span>{user.role === "contributor" ? t.creations : t.stories}</span><ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}

function ContributionList({ contributions, filter, t, onOpen, onDelete }) {
  const visible = filter === "drafts"
    ? contributions.filter((item) => item.status === "draft")
    : contributions;
  if (!visible.length) {
    return <EmptyState icon={filter === "drafts" ? FileText : Archive}>{filter === "drafts" ? t.emptyDrafts : t.emptyContributions}</EmptyState>;
  }
  return (
    <div className="rd-card-list">
      {visible.map((item) => (
        <article className="rd-record-card" key={item.id}>
          <div className="rd-record-copy">
            <span className={`rd-status rd-status-${item.status}`}>{item.status === "draft" ? t.draft : t.publishedStatus}</span>
            <h2>{item.title}</h2>
            <p>{t.category}: {t.categoryOptions[item.category] || item.category} · {item.completeness}% {t.complete}</p>
          </div>
          <div className="rd-record-actions">
            <button className="rd-button rd-button-secondary" onClick={() => onOpen(item)}>{t.edit}</button>
            <button className="rd-icon-button rd-danger" aria-label={`${t.delete}: ${item.title}`} onClick={() => onDelete(item)}><Trash2 size={18} /></button>
          </div>
        </article>
      ))}
    </div>
  );
}

function useSpeechRecognition(language, { onText, onError }) {
  const [state, setState] = useState("stopped");
  const [interim, setInterim] = useState("");
  const recognition = useRef(null);
  const startRequest = useRef(0);
  const processing = useRef(false);
  const callbacks = useRef({ onText, onError });
  callbacks.current = { onText, onError };

  const stop = useCallback(() => {
    startRequest.current += 1;
    if (!recognition.current) {
      processing.current = false;
      setState("stopped");
      setInterim("");
      return;
    }
    try {
      recognition.current.stop();
    } catch {
      try {
        recognition.current.abort();
      } catch {
        recognition.current = null;
        processing.current = false;
        setState("stopped");
        setInterim("");
      }
    }
  }, []);

  const start = useCallback(async () => {
    if (!window.isSecureContext) {
      callbacks.current.onError("insecure-context");
      return;
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      callbacks.current.onError("unsupported");
      return;
    }
    if (recognition.current) {
      stop();
      return;
    }
    const requestId = startRequest.current + 1;
    startRequest.current = requestId;
    setState("processing");
    try {
      if (navigator.permissions?.query) {
        const permission = await navigator.permissions.query({ name: "microphone" });
        if (requestId !== startRequest.current) return;
        if (permission.state === "denied") {
          setState("stopped");
          callbacks.current.onError("permission-denied");
          return;
        }
      }
    } catch {
      // Some browsers do not expose microphone permission queries; recognition handles the prompt.
    }
    if (requestId !== startRequest.current) return;
    let activeRecognition;
    try {
      activeRecognition = new Recognition();
      activeRecognition.lang = SPEECH_LANG[language] || SPEECH_LANG.en;
      activeRecognition.continuous = false;
      activeRecognition.interimResults = true;
      activeRecognition.maxAlternatives = 1;
    } catch {
      setState("stopped");
      callbacks.current.onError("unsupported");
      return;
    }
    recognition.current = activeRecognition;
    setInterim("");
    activeRecognition.onstart = () => {
      if (requestId === startRequest.current) setState("listening");
    };
    activeRecognition.onresult = (event) => {
      let finalText = "";
      let interimText = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal) finalText += result[0].transcript;
        else interimText += result[0].transcript;
      }
      setInterim(interimText);
      if (finalText.trim()) {
        processing.current = true;
        setState("processing");
        Promise.resolve(callbacks.current.onText(finalText.trim()))
          .catch(() => callbacks.current.onError("start-failed"))
          .finally(() => {
            processing.current = false;
            if (!recognition.current) setState("stopped");
          });
      } else {
        setState("listening");
      }
    };
    activeRecognition.onerror = (event) => {
      const error = event.error === "not-allowed" || event.error === "service-not-allowed"
        ? "permission-denied"
        : event.error || "start-failed";
      callbacks.current.onError(error);
      if (recognition.current === activeRecognition) recognition.current = null;
      processing.current = false;
      setState("stopped");
      setInterim("");
    };
    activeRecognition.onend = () => {
      if (recognition.current === activeRecognition) recognition.current = null;
      if (!processing.current) setState("stopped");
      setInterim("");
    };
    try {
      activeRecognition.start();
    } catch {
      recognition.current = null;
      processing.current = false;
      setState("stopped");
      callbacks.current.onError("start-failed");
    }
  }, [language, stop]);

  useEffect(() => () => {
    startRequest.current += 1;
    if (recognition.current) {
      recognition.current.onend = null;
      try {
        recognition.current.abort();
      } catch {
        try {
          recognition.current.stop();
        } catch {
          return;
        }
      }
      recognition.current = null;
    }
  }, []);

  return { state, interim, start, stop };
}

function ContributionEditor({ initial, language, t, onBack, onChanged }) {
  const blank = () => ({
    title: "", description: "", category: "other", language, transcript: "",
    materials: "", tools: "", preparation: "", steps: "", tips: "", mistakes: "",
    safety: "", regionalVariations: "", status: "draft", media: [],
  });
  const [form, setForm] = useState(() => initial || blank());
  const [current, setCurrent] = useState(initial || null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [questionSource, setQuestionSource] = useState("");
  const [publishConsent, setPublishConsent] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [currentQuestion, setCurrentQuestion] = useState(() => initial ? null : { kind: "intro" });
  const [reviewMode, setReviewMode] = useState(Boolean(initial));
  const [interviewComplete, setInterviewComplete] = useState(false);
  const [categoryKnown, setCategoryKnown] = useState(Boolean(initial));
  const [conversation, setConversation] = useState(() => [{
    id: "opening",
    role: "assistant",
    text: `${t.conversationGreeting} ${t.conversationOpening}`,
  }]);
  const recorder = useAudioRecorder();
  const photoRef = useRef(null);
  const audioRef = useRef(null);
  const messageSequence = useRef(0);
  const skippedFields = useRef(new Set());
  useEffect(() => {
    if (recorder.error) setError(recorderErrorMessage(recorder.error, t));
  }, [recorder.error, t]);
  const dictation = useSpeechRecognition(form.language, {
    onText: (text) => {
      if (reviewMode) {
        setForm((value) => ({ ...value, transcript: `${value.transcript}${value.transcript ? "\n" : ""}${text}` }));
      } else {
        setChatInput((value) => `${value}${value && !value.endsWith(" ") ? " " : ""}${text}`);
      }
      setNotice("");
      setError("");
    },
    onError: (issue) => setError(speechErrorMessage(issue, t)),
  });
  const filled = useMemo(() => FIELD_IDS.filter((field) => form[field]?.trim()).length, [form]);
  const complete = Math.round((filled / FIELD_IDS.length) * 100);

  useEffect(() => {
    setForm(initial || blank());
    setCurrent(initial || null);
  }, [initial?.id]);

  const update = (field, value) => setForm((previous) => ({ ...previous, [field]: value }));

  const addMessage = (role, text) => {
    messageSequence.current += 1;
    setConversation((messages) => [...messages, { id: `conversation-${messageSequence.current}`, role, text }]);
  };

  const speakMessage = (text) => {
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
        setNotice(t.ttsUnavailable);
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new window.SpeechSynthesisUtterance(text);
      utterance.lang = SPEECH_LANG[language] || SPEECH_LANG.en;
      utterance.onerror = (event) => {
        setNotice(event.error === "language-not-supported" ? t.ttsLanguageUnsupported : t.ttsUnavailable);
      };
      window.speechSynthesis.speak(utterance);
    } catch {
      setNotice(t.ttsUnavailable);
    }
  };

  const latestMessage = conversation[conversation.length - 1];
  useEffect(() => {
    if (latestMessage?.role === "assistant") speakMessage(latestMessage.text);
  }, [latestMessage, language]);
  useEffect(() => () => {
    window.speechSynthesis?.cancel();
  }, []);

  const persist = async (value = form, { notify = true } = {}) => {
    if (!value.title.trim()) {
      setError(t.invalidTitle);
      return null;
    }
    setBusy(true);
    setError("");
    try {
      const result = current
        ? await contributionApi.update(current.id, value)
        : await contributionApi.create(value);
      setCurrent(result.contribution);
      setForm(result.contribution);
      onChanged(result.contribution);
      if (notify) setNotice(t.savedMessage);
      return result.contribution;
    } catch (issue) {
      setError(messageFor(issue, t));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file, kind) => {
    const saved = current || await persist();
    if (!saved) return false;
    setBusy(true);
    setError("");
    try {
      const result = await contributionApi.upload(saved.id, file, kind);
      const updated = { ...saved, media: [...(saved.media || []), result.media] };
      setCurrent(updated);
      onChanged(updated);
      setNotice(t.savedMessage);
      return true;
    } catch (issue) {
      setError(messageFor(issue, t));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveRecording = async () => {
    if (recorder.blob) {
      const extension = recorder.blob.type.includes("mp4") ? "m4a" : recorder.blob.type.includes("ogg") ? "ogg" : "webm";
      const saved = await upload(new File([recorder.blob], `reroot-voice.${extension}`, { type: recorder.blob.type }), "audio");
      if (saved) recorder.clear();
    }
  };

  const findNextQuestion = async (saved) => {
    setBusy(true);
    setError("");
    try {
      const result = await contributionApi.questions(saved.id, { language, useAI: false });
      setQuestionSource(result.source);
      const next = result.questions.find((item) => !skippedFields.current.has(item.field));
      if (!next) {
        setCurrentQuestion(null);
        setInterviewComplete(true);
        addMessage("assistant", t.conversationComplete);
        return;
      }
      setInterviewComplete(false);
      setCurrentQuestion({ kind: "gap", field: next.field });
      addMessage("assistant", next.question);
    } catch (issue) {
      setCurrentQuestion(null);
      setError(messageFor(issue, t));
    } finally {
      setBusy(false);
    }
  };

  const submitAnswer = async (event) => {
    event.preventDefault();
    const answer = chatInput.trim();
    if (!answer || busy || !currentQuestion) return;
    dictation.stop();
    setError("");

    if (currentQuestion.kind === "intro") {
      const category = inferCategory(answer);
      setForm((value) => ({
        ...value,
        description: answer,
        transcript: answer,
        ...(category ? { category } : {}),
      }));
      setCategoryKnown(Boolean(category));
      setChatInput("");
      addMessage("contributor", answer);
      setCurrentQuestion({ kind: "title" });
      addMessage("assistant", t.conversationTitleQuestion);
      return;
    }

    if (currentQuestion.kind === "title" && answer.length < 2) {
      setError(t.invalidTitle);
      return;
    }

    let next;
    if (currentQuestion.kind === "title") {
      next = { ...form, title: answer };
    } else if (currentQuestion.kind === "category") {
      next = {
        ...form,
        category: inferCategory(answer) || "other",
      };
    } else {
      const { field } = currentQuestion;
      next = {
        ...form,
        [field]: answer,
      };
    }

    const saved = await persist(next, { notify: false });
    if (!saved) return;
    setChatInput("");
    addMessage("contributor", answer);

    if (currentQuestion.kind === "title" && !categoryKnown) {
      setCurrentQuestion({ kind: "category" });
      addMessage("assistant", t.conversationCategoryQuestion);
      return;
    }
    await findNextQuestion(saved);
  };

  const skipQuestion = () => {
    if (currentQuestion?.kind !== "gap" || !current) return;
    dictation.stop();
    skippedFields.current.add(currentQuestion.field);
    addMessage("contributor", `${t.conversationSkipped} ${t[currentQuestion.field]}`);
    void findNextQuestion(current);
  };

  const continueConversation = () => {
    dictation.stop();
    setReviewMode(false);
    if (current) void findNextQuestion(current);
  };

  const publish = async () => {
    if (!publishConsent) {
      setError(t.publishRequired);
      return;
    }
    const saved = await persist();
    if (!saved) return;
    setBusy(true);
    setError("");
    try {
      await contributionApi.publish(saved.id, true);
      const updated = { ...saved, status: "published" };
      setForm(updated);
      setCurrent(updated);
      onChanged(updated);
      setNotice(t.published);
      setPublishConsent(false);
    } catch (issue) {
      setError(messageFor(issue, t));
    } finally {
      setBusy(false);
    }
  };

  const deleteMedia = async (item) => {
    if (!current || !window.confirm(t.deleteConfirm)) return;
    try {
      await contributionApi.removeMedia(current.id, item.id);
      const updated = { ...current, media: current.media.filter((media) => media.id !== item.id) };
      setCurrent(updated);
      onChanged(updated);
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };

  return (
    <section className="rd-content">
      <button className="rd-back-button" onClick={onBack}><ArrowLeft size={17} />{t.contributions}</button>
      <PageTitle
        title={reviewMode ? form.title || t.newContribution : t.conversationTitle}
        description={reviewMode ? t.incompleteLabel : t.conversationIntroDescription}
        action={reviewMode && current && current.status !== "published"
          ? <button className="rd-button rd-button-secondary" onClick={continueConversation}>{t.conversationContinue}</button>
          : null}
      />
      <ErrorMessage>{error}</ErrorMessage>
      {notice && <p className="rd-notice" role="status">{notice}</p>}
      {!reviewMode && <div className="rd-conversation-layout">
        <div className="rd-panel rd-conversation-panel">
          <div className="rd-conversation-log" aria-live="polite">
            {conversation.map((message) => <ConversationMessage key={message.id} message={message} t={t} onListen={speakMessage} />)}
          </div>
          <form className="rd-conversation-compose" onSubmit={(event) => void submitAnswer(event)}>
            <label className="rd-label" htmlFor="rd-conversation-input">{t.conversationInput}</label>
            <textarea
              id="rd-conversation-input"
              className="rd-input"
              rows={3}
              maxLength={currentQuestion?.kind === "intro" ? 1200 : currentQuestion?.kind === "gap" ? 10000 : 120}
              value={chatInput}
              onChange={(event) => setChatInput(event.target.value)}
              placeholder={t.conversationPlaceholder}
              aria-describedby="rd-conversation-wispr-hint"
              disabled={!currentQuestion || busy}
            />
            <p id="rd-conversation-wispr-hint" className="rd-muted">{t.wisprFieldHint}</p>
            <div className="rd-conversation-actions">
              <button
                type="button"
                className={`rd-conversation-mic${dictation.state === "stopped" ? "" : " rd-conversation-mic-active"}`}
                onClick={dictation.state === "stopped" ? dictation.start : dictation.stop}
                disabled={!currentQuestion || busy}
                aria-pressed={dictation.state !== "stopped"}
              >
                <Mic size={26} />{dictation.state === "stopped" ? t.conversationSpeak : t.stopListening}
              </button>
              <button type="submit" className="rd-button rd-button-primary" disabled={!currentQuestion || busy || !chatInput.trim()}>
                <Send size={17} />{busy ? t.saving : t.conversationSend}
              </button>
            </div>
            <SpeechStatus state={dictation.state} interim={dictation.interim} t={t} />
            {currentQuestion?.kind === "gap" && (
              <button type="button" className="rd-text-button" onClick={skipQuestion} disabled={busy}>{t.conversationSkip}</button>
            )}
          </form>
        </div>
        <aside className="rd-conversation-side">
          <div className="rd-panel rd-form-panel">
            <div className="rd-progress-label"><strong>{t.complete}</strong><span>{complete}%</span></div>
            <div className="rd-progress"><span style={{ width: `${complete}%` }} /></div>
            <p className="rd-muted">{questionSource === "openai" ? t.aiSource : t.ruleBased}</p>
            {interviewComplete && <p className="rd-notice" role="status">{t.conversationReadyForReview}</p>}
            {current && <button className="rd-button rd-button-primary" onClick={() => { dictation.stop(); setReviewMode(true); }}>{t.conversationReview}</button>}
          </div>
          <ContributionMedia
            current={current}
            form={form}
            t={t}
            recorder={recorder}
            audioRef={audioRef}
            photoRef={photoRef}
            busy={busy}
            onRecordStart={() => {
              dictation.stop();
              recorder.start().catch((issue) => setError(recorderErrorMessage(issue, t)));
            }}
            onRecordStop={recorder.stop}
            onSaveRecording={saveRecording}
            onUpload={upload}
            onDelete={deleteMedia}
          />
        </aside>
      </div>}
      {reviewMode && <div className="rd-editor-grid">
        <div className="rd-panel rd-form-panel">
          <h2>{t.share}</h2>
          <p id="rd-contributor-wispr-hint" className="rd-muted">{t.wisprFieldHint}</p>
          <label className="rd-label">{t.title}
            <input className="rd-input" maxLength={120} value={form.title} onChange={(event) => update("title", event.target.value)} aria-describedby="rd-contributor-wispr-hint" />
          </label>
          <label className="rd-label">{t.description}
            <textarea className="rd-input" rows={2} maxLength={1200} value={form.description} onChange={(event) => update("description", event.target.value)} aria-describedby="rd-contributor-wispr-hint" />
          </label>
          <div className="rd-form-row">
            <label className="rd-label">{t.category}
              <select className="rd-input" value={form.category} onChange={(event) => update("category", event.target.value)}>
                {CATEGORY_IDS.map((id) => <option value={id} key={id}>{t.categoryOptions[id]}</option>)}
              </select>
            </label>
            <label className="rd-label">{t.language}
              <select className="rd-input" value={form.language} onChange={(event) => update("language", event.target.value)}>
                <option value="en">English</option><option value="kn">ಕನ್ನಡ · Kannada</option><option value="hi">हिन्दी · Hindi</option>
              </select>
            </label>
          </div>
          <label className="rd-label">{t.transcript}
            <textarea className="rd-input rd-large-textarea" rows={5} value={form.transcript} onChange={(event) => update("transcript", event.target.value)} aria-describedby="rd-contributor-wispr-hint" />
          </label>
          <div className="rd-button-row">
            <button type="button" className="rd-button rd-button-secondary" onClick={dictation.state === "stopped" ? dictation.start : dictation.stop}>
              <Mic size={18} />{dictation.state === "stopped" ? t.dictation : t.stopListening}
            </button>
            <button className="rd-button rd-button-primary" onClick={() => void persist()} disabled={busy}>{busy ? t.saving : t.saveDraft}</button>
          </div>
          <SpeechStatus state={dictation.state} interim={dictation.interim} t={t} />
          <p className="rd-muted">{t.voiceNote}</p>
          <details className="rd-section-fields">
            <summary>{t.missing}</summary>
            {FIELD_IDS.map((field) => (
              <label className="rd-label" key={field}>{t[field]}
                <textarea className="rd-input" rows={2} value={form[field] || ""} onChange={(event) => update(field, event.target.value)} aria-describedby="rd-contributor-wispr-hint" />
              </label>
            ))}
          </details>
        </div>

        <div className="rd-panel rd-form-panel">
          <h2>{t.voice}</h2>
          <p className="rd-muted">{t.voiceNote}</p>
          <div className="rd-button-row">
            {!recorder.recording
              ? <button type="button" className="rd-button rd-button-secondary" onClick={() => recorder.start().catch((issue) => setError(recorderErrorMessage(issue, t)))}><Mic size={19} />{t.record}</button>
              : <button className="rd-button rd-button-danger" onClick={recorder.stop}><X size={18} />{t.stop}</button>}
            {recorder.recording && <span className="rd-live"><span />{t.recording}</span>}
          </div>
          {recorder.blob && <>
            <audio controls src={recorder.previewUrl}>{t.audioPlaybackUnavailable}</audio>
            <button className="rd-button rd-button-primary" onClick={saveRecording}>{t.saveRecording}</button>
          </>}
          {current?.media?.filter((item) => item.kind === "audio").map((item) => (
            <div className="rd-media-row" key={item.id}><audio controls src={item.url} /><button className="rd-icon-button rd-danger" aria-label={t.delete} onClick={() => void deleteMedia(item)}><Trash2 size={17} /></button></div>
          ))}
          <label className="rd-upload-button"><FileAudio size={19} />{t.uploadAudio}
            <input ref={audioRef} type="file" accept="audio/*" onChange={(event) => event.target.files?.[0] && void upload(event.target.files[0], "audio")} />
          </label>
        </div>

        <div className="rd-panel rd-form-panel">
          <h2>{t.uploadPhoto}</h2>
          <label className="rd-upload-button"><ImagePlus size={19} />{t.uploadPhoto}
            <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => event.target.files?.[0] && void upload(event.target.files[0], "image")} />
          </label>
          <div className="rd-photo-grid">
            {current?.media?.filter((item) => item.kind === "image").map((item) => (
              <figure key={item.id}><img src={item.url} alt={form.title || t.uploadPhoto} /><button className="rd-icon-button rd-danger" aria-label={t.delete} onClick={() => void deleteMedia(item)}><Trash2 size={17} /></button></figure>
            ))}
          </div>
        </div>

        <div className="rd-panel rd-review-panel">
          <p className="rd-eyebrow">{t.review}</p>
          <h2>{form.title || t.title}</h2>
          {form.description && <p>{form.description}</p>}
          <div className="rd-review-grid">
            {FIELD_IDS.map((field) => (
              <div key={field}><h3>{t[field]}</h3><p>{form[field]?.trim() || <span className="rd-missing">{t.incomplete}</span>}</p></div>
            ))}
          </div>
          <div className="rd-review-footer">
            <span>{t.complete}: <strong>{complete}%</strong></span>
            <label className="rd-checkbox"><input type="checkbox" checked={publishConsent} onChange={(event) => setPublishConsent(event.target.checked)} /><span>{t.publishConsent}</span></label>
            <button className="rd-button rd-button-primary" onClick={() => void publish()} disabled={busy || form.status === "published"}><Check size={18} />{form.status === "published" ? t.publishedStatus : t.publish}</button>
          </div>
        </div>
      </div>}
    </section>
  );
}

function ContributionPage({ section, language, t, setSection }) {
  const [items, setItems] = useState([]);
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = await contributionApi.list();
      setItems(result.contributions);
      setError("");
    } catch (issue) {
      setError(messageFor(issue, t));
    } finally {
      setBusy(false);
    }
  }, [t]);

  useEffect(() => { void refresh(); }, [refresh]);

  const onChanged = (contribution) => {
    setActive(contribution);
    setItems((previous) => [contribution, ...previous.filter((item) => item.id !== contribution.id)]);
  };

  const remove = async (contribution) => {
    if (!window.confirm(t.deleteConfirm)) return;
    try {
      await contributionApi.remove(contribution.id);
      setItems((previous) => previous.filter((item) => item.id !== contribution.id));
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };

  if (editing) {
    return <ContributionEditor initial={active} language={language} t={t} onBack={() => { setEditing(false); void refresh(); }} onChanged={onChanged} />;
  }
  const drafts = section === "drafts";
  return (
    <section className="rd-content">
      <PageTitle
        title={drafts ? t.drafts : section === "share" ? t.share : t.contributions}
        description={drafts ? t.emptyDrafts : t.contributorHome}
        action={<button className="rd-button rd-button-primary" onClick={() => { setActive(null); setEditing(true); }}><Plus size={18} />{t.newContribution}</button>}
      />
      <ErrorMessage>{error}</ErrorMessage>
      {busy ? <Loading label={t.loading} /> : <ContributionList contributions={items} filter={drafts ? "drafts" : "all"} t={t} onOpen={(item) => { setActive(item); setEditing(true); }} onDelete={remove} />}
    </section>
  );
}

function ModuleCard({ module, t, onOpen }) {
  return (
    <button className="rd-module-card" onClick={() => onOpen(module)}>
      <span className="rd-module-category">{t.categoryOptions[module.category] || module.category}</span>
      <h2>{module.title}</h2>
      <p>{module.description || module.transcript || t.incompleteLabel}</p>
      <span className="rd-module-credit">{t.contributorCredit} {module.contributor?.name}</span>
      <span className="rd-module-footer">{module.completeness}% {t.complete}<ArrowRight size={17} /></span>
    </button>
  );
}

function ModuleDetail({ module: initialModule, t, onBack, onChanged }) {
  const [module, setModule] = useState(initialModule);
  const [error, setError] = useState("");
  const toggleBookmark = async () => {
    try {
      await learningApi.bookmark(module.id, !module.bookmarked);
      const updated = { ...module, bookmarked: !module.bookmarked };
      setModule(updated);
      onChanged(updated);
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };
  const toggleComplete = async () => {
    try {
      await learningApi.markCompleted(module.id, !module.completed);
      const updated = { ...module, completed: !module.completed };
      setModule(updated);
      onChanged(updated);
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };
  return (
    <section className="rd-content">
      <button className="rd-back-button" onClick={onBack}><ArrowLeft size={17} />{t.discover}</button>
      <PageTitle title={module.title} description={`${t.contributorCredit} ${module.contributor.name} · ${t.categoryOptions[module.category] || module.category}`} />
      <ErrorMessage>{error}</ErrorMessage>
      <div className="rd-module-detail">
        <div className="rd-panel">
          <p>{module.description || t.incompleteLabel}</p>
          {module.transcript && <blockquote>{module.transcript}</blockquote>}
          {FIELD_IDS.map((field) => (
            <section className="rd-module-section" key={field}>
              <h2>{t[field]}</h2>
              {module[field] ? <p>{module[field]}</p> : <p className="rd-missing">{t.incomplete}</p>}
            </section>
          ))}
          <div className="rd-button-row">
            <button className={`rd-button ${module.bookmarked ? "rd-button-primary" : "rd-button-secondary"}`} onClick={() => void toggleBookmark()}>
              <Bookmark size={18} />{module.bookmarked ? t.unbookmark : t.bookmark}
            </button>
            <button className="rd-button rd-button-secondary" onClick={() => void toggleComplete()}>
              <Check size={18} />{module.completed ? t.markIncomplete : t.markComplete}
            </button>
          </div>
          {module.completed && <p className="rd-notice">{t.lessonComplete}</p>}
        </div>
        <aside className="rd-panel rd-media-panel">
          <h2>{t.voice}</h2>
          {module.media.length ? module.media.map((item) => item.kind === "image"
            ? <img className="rd-module-photo" src={item.url} alt={module.title} key={item.id} />
            : <audio controls src={item.url} key={item.id} />) : <p className="rd-muted">{t.noMedia}</p>}
        </aside>
      </div>
    </section>
  );
}

function DiscoverPage({ language, t }) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [modules, setModules] = useState([]);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const skipQueryEffect = useRef(false);
  const search = useCallback(async (searchQuery = query) => {
    setBusy(true);
    try {
      const result = await learningApi.discover(searchQuery, category);
      setModules(result.modules);
      setError("");
    } catch (issue) {
      setError(messageFor(issue, t));
    } finally {
      setBusy(false);
    }
  }, [query, category, t]);

  const recognize = useSpeechRecognition(language, {
    onText: (text) => {
      const nextQuery = `${query} ${text}`.trim();
      skipQueryEffect.current = true;
      setQuery(nextQuery);
      setError("");
      return search(nextQuery);
    },
    onError: (issue) => setError(speechErrorMessage(issue, t)),
  });

  useEffect(() => {
    if (skipQueryEffect.current) {
      skipQueryEffect.current = false;
      return;
    }
    void search();
  }, [search]);
  if (selected) return <ModuleDetail module={selected} t={t} onBack={() => setSelected(null)} onChanged={(updated) => setModules((list) => list.map((item) => item.id === updated.id ? updated : item))} />;

  return (
    <section className="rd-content">
      <PageTitle title={t.discover} description={t.learnerHome} />
      <form className="rd-search-row" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <label className="rd-search-box"><Search size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.search} aria-describedby="rd-search-wispr-hint" /></label>
        <button type="button" className="rd-button rd-button-secondary" onClick={recognize.state === "stopped" ? recognize.start : recognize.stop}>
          <Mic size={17} />{recognize.state === "stopped" ? t.searchVoice : t.stopListening}
        </button>
        <select className="rd-input rd-category-select" value={category} onChange={(event) => setCategory(event.target.value)}>
          <option value="">{t.categoryAll}</option>
          {CATEGORY_IDS.map((id) => <option value={id} key={id}>{t.categoryOptions[id]}</option>)}
        </select>
      </form>
      <p id="rd-search-wispr-hint" className="rd-muted">{t.wisprSearchHint}</p>
      <SpeechStatus state={recognize.state} interim={recognize.interim} t={t} />
      <ErrorMessage>{error}</ErrorMessage>
      {busy ? <Loading label={t.loading} /> : modules.length
        ? <div className="rd-module-grid">{modules.map((module) => <ModuleCard key={module.id} module={module} t={t} onOpen={setSelected} />)}</div>
        : <EmptyState icon={Compass}>{t.emptyModules}</EmptyState>}
    </section>
  );
}

function LearningPage({ type, t }) {
  const [modules, setModules] = useState([]);
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const result = type === "saved" ? await learningApi.saved() : await learningApi.progress();
      setModules(result.modules);
      setError("");
    } catch (issue) {
      setError(messageFor(issue, t));
    } finally {
      setBusy(false);
    }
  }, [type, t]);
  useEffect(() => { void refresh(); }, [refresh]);
  if (selected) return <ModuleDetail module={selected} t={t} onBack={() => { setSelected(null); void refresh(); }} onChanged={() => void refresh()} />;
  return (
    <section className="rd-content">
      <PageTitle title={type === "saved" ? t.saved : t.learning} />
      <ErrorMessage>{error}</ErrorMessage>
      {busy ? <Loading label={t.loading} /> : modules.length
        ? <div className="rd-module-grid">{modules.map((module) => <ModuleCard key={module.id} module={module} t={t} onOpen={setSelected} />)}</div>
        : <EmptyState icon={type === "saved" ? Bookmark : BookOpen}>{type === "saved" ? t.emptySaved : t.emptyLearning}</EmptyState>}
    </section>
  );
}

function StoriesPage({ user, t }) {
  const [stories, setStories] = useState([]);
  const [modules, setModules] = useState([]);
  const [text, setText] = useState("");
  const [learned, setLearned] = useState("");
  const [difficulties, setDifficulties] = useState("");
  const [moduleId, setModuleId] = useState("");
  const [image, setImage] = useState(null);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recorder = useAudioRecorder();
  const photoInput = useRef(null);
  useEffect(() => {
    if (recorder.error) setError(recorderErrorMessage(recorder.error, t));
  }, [recorder.error, t]);

  const refresh = useCallback(async () => {
    try {
      const result = await storyApi.list();
      setStories(result.stories);
      setError("");
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  }, [t]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    if (user.role !== "learner") return;
    learningApi.discover().then((result) => setModules(result.modules)).catch((issue) => setError(messageFor(issue, t)));
  }, [user.role, t]);

  const post = async (event) => {
    event.preventDefault();
    if (!moduleId || !consent) {
      setError(!moduleId ? t.noLinkedModule : t.consentRequired);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await storyApi.create({ moduleId, text, learned, difficulties, consent: "true" }, image, recorder.blob);
      setText("");
      setLearned("");
      setDifficulties("");
      setImage(null);
      setConsent(false);
      recorder.clear();
      if (photoInput.current) photoInput.current.value = "";
      await refresh();
    } catch (issue) {
      setError(messageFor(issue, t));
    } finally {
      setBusy(false);
    }
  };

  const updateStory = async (story) => {
    const next = window.prompt(`${t.editStory}\n${t.wisprFieldHint}`, story.text);
    if (next === null || next.trim() === story.text) return;
    try {
      await storyApi.update(story.id, { text: next, learned: story.learned, difficulties: story.difficulties });
      await refresh();
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };
  const deleteStory = async (story) => {
    if (!window.confirm(t.deleteConfirm)) return;
    try {
      await storyApi.remove(story.id);
      setStories((previous) => previous.filter((item) => item.id !== story.id));
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };
  const toggleLike = async (story) => {
    try {
      await storyApi.like(story.id, !story.liked);
      setStories((previous) => previous.map((item) => item.id === story.id ? { ...item, liked: !item.liked, likes: item.likes + (item.liked ? -1 : 1) } : item));
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };
  const addComment = async (story, event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = new FormData(form).get("body");
    if (typeof body !== "string" || !body.trim()) return;
    try {
      const result = await storyApi.comment(story.id, body);
      setStories((previous) => previous.map((item) => item.id === story.id ? { ...item, comments: [...item.comments, result.comment] } : item));
      form.reset();
    } catch (issue) {
      setError(messageFor(issue, t));
    }
  };

  return (
    <section className="rd-content">
      <PageTitle title={user.role === "contributor" ? t.creations : t.stories} description={user.role === "contributor" ? t.contributorHome : t.learnerHome} />
      <ErrorMessage>{error}</ErrorMessage>
      {user.role === "learner" && (
        <form className="rd-panel rd-story-form" onSubmit={post}>
          <h2>{t.storyTitle}</h2>
          <p id="rd-story-wispr-hint" className="rd-muted">{t.wisprFieldHint}</p>
          <label className="rd-label">{t.linkedModule}
            <select className="rd-input" value={moduleId} onChange={(event) => setModuleId(event.target.value)}>
              <option value="">{t.noLinkedModule}</option>
              {modules.map((item) => <option key={item.id} value={item.id}>{item.title} — {item.contributor.name}</option>)}
            </select>
          </label>
          <label className="rd-label">{t.learned}<textarea className="rd-input" rows={2} value={learned} onChange={(event) => setLearned(event.target.value)} aria-describedby="rd-story-wispr-hint" /></label>
          <label className="rd-label">{t.difficulties}<textarea className="rd-input" rows={2} value={difficulties} onChange={(event) => setDifficulties(event.target.value)} aria-describedby="rd-story-wispr-hint" /></label>
          <label className="rd-label">{t.textOnly}<textarea className="rd-input" rows={3} value={text} onChange={(event) => setText(event.target.value)} aria-describedby="rd-story-wispr-hint" /></label>
          <div className="rd-button-row">
            <label className="rd-upload-button"><ImagePlus size={18} />{t.choosePhoto}<input ref={photoInput} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={(event) => setImage(event.target.files?.[0] || null)} /></label>
            {!recorder.recording
              ? <button type="button" className="rd-button rd-button-secondary" onClick={() => recorder.start().catch((issue) => setError(recorderErrorMessage(issue, t)))}><Mic size={18} />{t.chooseAudio}</button>
              : <button type="button" className="rd-button rd-button-danger" onClick={recorder.stop}>{t.stop}</button>}
            {recorder.recording && <span className="rd-live"><span />{t.recording}</span>}
          </div>
          {recorder.blob && <div className="rd-recording-preview"><audio controls src={recorder.previewUrl}>{t.audioPlaybackUnavailable}</audio><p className="rd-notice">{t.voice}: {recorder.blob.size} bytes</p></div>}
          {image && <p className="rd-muted">{image.name}</p>}
          <label className="rd-checkbox"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /><span>{t.publicConsent}</span></label>
          <button className="rd-button rd-button-primary" disabled={busy || recorder.recording}><Send size={17} />{t.postStory}</button>
        </form>
      )}
      {!stories.length
        ? <EmptyState icon={Users}>{t.emptyStories}</EmptyState>
        : <div className="rd-story-list">{stories.map((story) => (
          <article className="rd-story-card" key={story.id}>
            <div className="rd-story-meta"><strong>{story.author.name}</strong><time>{new Date(story.createdAt).toLocaleDateString()}</time></div>
            {story.module && <p className="rd-attribution">{t.inspiredBy} <strong>{story.module.title}</strong> · {t.contributorCredit} {story.module.contributor}</p>}
            {story.learned && <p><strong>{t.learned}:</strong> {story.learned}</p>}
            {story.text && <p>{story.text}</p>}
            {story.difficulties && <p><strong>{t.difficulties}:</strong> {story.difficulties}</p>}
            <div className="rd-story-media">{story.media.map((item) => item.kind === "image"
              ? <img src={item.url} alt={story.module?.title || t.storyTitle} key={item.id} />
              : <audio controls src={item.url} key={item.id} />)}</div>
            <div className="rd-story-actions">
              <button className={`rd-text-button ${story.liked ? "rd-liked" : ""}`} onClick={() => void toggleLike(story)}><Heart size={17} />{story.liked ? t.unlike : t.like} · {story.likes}</button>
              {story.author.id === user.id && <>
                <button className="rd-text-button" onClick={() => void updateStory(story)}>{t.edit}</button>
                <button className="rd-text-button rd-danger" onClick={() => void deleteStory(story)}><Trash2 size={16} />{t.delete}</button>
              </>}
            </div>
            <div className="rd-comments">
              {story.comments.map((comment) => <p key={comment.id}><strong>{comment.authorName}:</strong> {comment.body}</p>)}
              <form className="rd-comment-form" onSubmit={(event) => void addComment(story, event)}>
                <input name="body" className="rd-input" maxLength={1000} placeholder={t.comment} aria-describedby={`rd-comment-wispr-hint-${story.id}`} />
                <button className="rd-icon-button" aria-label={t.addComment}><MessageCircle size={18} /></button>
              </form>
              <p id={`rd-comment-wispr-hint-${story.id}`} className="rd-muted">{t.wisprFieldHint}</p>
            </div>
          </article>
        ))}</div>}
    </section>
  );
}

function ProfilePage({ user, t, onLogout }) {
  const role = user.role === "contributor" ? t.roleContributor : t.roleLearner;
  return (
    <section className="rd-content">
      <PageTitle title={t.profile} description={t.account} />
      <div className="rd-panel rd-profile-card">
        <div className="rd-profile-avatar" aria-hidden="true">{user.name.slice(0, 1).toLocaleUpperCase()}</div>
        <div><p className="rd-eyebrow">{role}</p><h2>{user.name}</h2><p>{user.identifier.value}</p><p className="rd-muted">{t.profileBody}</p></div>
        <button className="rd-button rd-button-danger" onClick={onLogout}><LogOut size={18} />{t.logout}</button>
      </div>
    </section>
  );
}

const CONTRIBUTOR_NAV = [
  ["home", Home], ["share", Mic], ["contributions", Archive], ["drafts", FileText], ["creations", Users], ["profile", Settings],
];
const LEARNER_NAV = [
  ["home", Home], ["discover", Compass], ["learning", BookOpen], ["saved", Bookmark], ["creations", Feather], ["stories", Users], ["profile", Settings],
];

export default function Dashboard({ user, language, onLogout }) {
  const t = dashboardText(language);
  const [section, setSection] = useState("home");
  const [logoutError, setLogoutError] = useState("");
  const nav = user.role === "contributor" ? CONTRIBUTOR_NAV : LEARNER_NAV;
  const labels = {
    home: t.home, share: t.share, contributions: t.contributions, drafts: t.drafts,
    creations: user.role === "contributor" ? t.creations : t.myCreations,
    discover: t.discover, learning: t.learning, saved: t.saved, stories: t.stories, profile: t.profile,
  };

  const logout = async () => {
    setLogoutError("");
    try {
      await onLogout();
    } catch {
      setLogoutError(t.logoutFailed);
    }
  };

  const go = (next) => {
    setSection(next);
    setLogoutError("");
  };

  let page;
  if (section === "home") page = <HomePage user={user} t={t} go={go} />;
  else if (["share", "contributions", "drafts"].includes(section) && user.role === "contributor") {
    page = <ContributionPage section={section} language={language} t={t} setSection={setSection} />;
  }   else if (section === "discover" && user.role === "learner") page = <DiscoverPage language={language} t={t} />;
  else if (section === "learning" && user.role === "learner") page = <LearningPage type="progress" t={t} />;
  else if (section === "saved" && user.role === "learner") page = <LearningPage type="saved" t={t} />;
  else if (section === "creations" || section === "stories") page = <StoriesPage user={user} t={t} />;
  else if (section === "profile") page = <ProfilePage user={user} t={t} onLogout={() => void logout()} />;
  else page = <HomePage user={user} t={t} go={go} />;

  return (
    <div className="rd-app">
      <aside className="rd-sidebar">
        <button className="rd-brand" onClick={() => go("home")} aria-label="ReRoot home">
          <span className="rd-brand-mark"><Feather size={21} /></span><span>ReRoot</span>
        </button>
        <p className="rd-sidebar-label">{user.role === "contributor" ? t.roleContributor : t.roleLearner}</p>
        <nav className="rd-nav" aria-label="Dashboard">
          {nav.map(([key, Icon]) => (
            <button key={key} className={section === key ? "rd-nav-item rd-nav-active" : "rd-nav-item"} aria-current={section === key ? "page" : undefined} onClick={() => go(key)}>
              <Icon size={19} aria-hidden="true" /><span>{labels[key]}</span>
            </button>
          ))}
        </nav>
        <div className="rd-sidebar-user"><span>{user.name.slice(0, 1).toLocaleUpperCase()}</span><div><strong>{user.name}</strong><small>{user.role === "contributor" ? t.roleContributor : t.roleLearner}</small></div></div>
        <button className="rd-sidebar-logout" onClick={() => void logout()}><LogOut size={18} />{t.logout}</button>
      </aside>
      <div className="rd-main-column">
        <header className="rd-topbar">
          <button className="rd-brand rd-mobile-brand" onClick={() => go("home")}><span className="rd-brand-mark"><Feather size={19} /></span><span>ReRoot</span></button>
          <span className="rd-topbar-greeting">{user.name}</span>
          <button className="rd-icon-button rd-mobile-logout" aria-label={t.logout} onClick={() => void logout()}><LogOut size={19} /></button>
        </header>
        <nav className="rd-mobile-nav" aria-label="Dashboard">
          {nav.map(([key, Icon]) => <button key={key} className={section === key ? "rd-mobile-nav-active" : ""} onClick={() => go(key)}><Icon size={18} /><span>{labels[key]}</span></button>)}
        </nav>
        <main className="rd-main">
          {logoutError && <ErrorMessage>{logoutError}</ErrorMessage>}
          {page}
        </main>
      </div>
    </div>
  );
}
