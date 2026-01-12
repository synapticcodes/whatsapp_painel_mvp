import { useEffect, useMemo, useRef, useState } from 'react';
import type { MessageDTO, TemplateDTO } from '../types';

type Props = {
  onSend: (text: string) => void;
  onSendTemplate: (params: {
    templateName: string;
    languageCode: string;
    bodyParams?: string[];
  }) => void;
  onUploadMedia: (file: File) => void;
  replyTo?: MessageDTO;
  onCancelReply: () => void;
  templates: TemplateDTO[];
};

function getBodyParamCount(template?: TemplateDTO) {
  if (!template?.components?.length) {
    return 0;
  }
  const body = template.components.find(
    (component) => component.type?.toLowerCase() === 'body'
  );
  if (!body?.text) {
    return 0;
  }
  const matches = [...body.text.matchAll(/\{\{(\d+)\}\}/g)];
  const indices = matches.map((match) => Number(match[1])).filter((value) => Number.isFinite(value));
  return indices.length ? Math.max(...indices) : 0;
}

function getTemplateKey(template: TemplateDTO) {
  return `${template.name}::${template.language}`;
}

export default function Composer({
  onSend,
  onSendTemplate,
  onUploadMedia,
  replyTo,
  onCancelReply,
  templates,
}: Props) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'text' | 'template'>('text');
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [templateParams, setTemplateParams] = useState<string[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeTemplate = useMemo(() => {
    if (!templates.length) {
      return undefined;
    }
    return (
      templates.find((template) => getTemplateKey(template) === selectedTemplate) ||
      templates[0]
    );
  }, [templates, selectedTemplate]);

  const bodyParamCount = useMemo(
    () => getBodyParamCount(activeTemplate),
    [activeTemplate]
  );

  const languageCode = activeTemplate?.language || '';

  useEffect(() => {
    if (!activeTemplate) {
      return;
    }
    const nextKey = getTemplateKey(activeTemplate);
    if (nextKey !== selectedTemplate) {
      setSelectedTemplate(nextKey);
    }
  }, [activeTemplate, selectedTemplate]);

  useEffect(() => {
    if (!bodyParamCount) {
      setTemplateParams([]);
      return;
    }
    setTemplateParams((prev) => {
      const next = prev.slice(0, bodyParamCount);
      while (next.length < bodyParamCount) {
        next.push('');
      }
      return next;
    });
  }, [bodyParamCount]);

  function handleSubmit() {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  }

  function handleTemplateSubmit() {
    if (!activeTemplate) {
      return;
    }
    const params = templateParams.map((value) => value.trim());
    const needsParams = bodyParamCount > 0;
    if (needsParams && params.some((value) => !value)) {
      return;
    }
    onSendTemplate({
      templateName: activeTemplate.name,
      languageCode,
      bodyParams: needsParams ? params : undefined,
    });
    setTemplateParams((prev) => prev.map(() => ''));
  }

  const canSendTemplate =
    Boolean(activeTemplate) &&
    (bodyParamCount === 0 || templateParams.every((value) => value.trim().length > 0));

  return (
    <div className="composer">
      {replyTo && (
        <div className="reply-banner">
          <div>
            <span className="reply-label">Respondendo a</span>
            <span className="reply-text">{replyTo.textBody || `[${replyTo.type}]`}</span>
          </div>
          <button type="button" className="reply-cancel" onClick={onCancelReply}>
            Cancelar
          </button>
        </div>
      )}
      <div className="composer-tools">
        <button
          type="button"
          className={`tool-button ${mode === 'text' ? 'active' : ''}`}
          onClick={() => setMode('text')}
        >
          Texto
        </button>
        <button
          type="button"
          className={`tool-button ${mode === 'template' ? 'active' : ''}`}
          onClick={() => setMode('template')}
        >
          Modelo
        </button>
      </div>
      {mode === 'template' && (
        <div className="template-panel">
          {templates.length ? (
            <>
              <label className="template-label" htmlFor="template-select">
                Modelo
              </label>
              <select
                id="template-select"
                className="template-select"
                value={activeTemplate ? getTemplateKey(activeTemplate) : ''}
                onChange={(event) => setSelectedTemplate(event.target.value)}
              >
                {templates.map((template) => (
                  <option key={getTemplateKey(template)} value={getTemplateKey(template)}>
                    {template.name} ({template.language})
                  </option>
                ))}
              </select>
              {languageCode && (
                <div className="template-language">Idioma: {languageCode}</div>
              )}
              {bodyParamCount > 0 && (
                <div className="template-params">
                  {Array.from({ length: bodyParamCount }).map((_, index) => (
                    <input
                      key={`param-${index}`}
                      className="template-input"
                      type="text"
                      value={templateParams[index] || ''}
                      placeholder={`Parâmetro ${index + 1}`}
                      onChange={(event) => {
                        const value = event.target.value;
                        setTemplateParams((prev) => {
                          const next = [...prev];
                          next[index] = value;
                          return next;
                        });
                      }}
                    />
                  ))}
                </div>
              )}
              <button
                className="send-button template-send"
                type="button"
                onClick={handleTemplateSubmit}
                disabled={!canSendTemplate}
              >
                Enviar modelo
              </button>
            </>
          ) : (
            <div className="template-empty">Nenhum modelo disponível.</div>
          )}
        </div>
      )}
      <div className="composer-row">
        <button
          className="attach-button"
          type="button"
          onClick={() => fileInputRef.current?.click()}
        >
          Anexar
        </button>
        <input
          ref={fileInputRef}
          type="file"
          className="file-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              onUploadMedia(file);
              event.target.value = '';
            }
          }}
        />
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Digite uma mensagem..."
          rows={1}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              handleSubmit();
            }
          }}
        />
        <button
          className="send-button"
          type="button"
          onClick={handleSubmit}
          disabled={!text.trim()}
        >
          Enviar
        </button>
      </div>
    </div>
  );
}
