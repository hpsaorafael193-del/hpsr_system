"use client";

import { specialtyLabel } from "@/lib/specialty-label";
import {useManualRefresh} from "@/lib/manual-data-refresh";

import { StyledSelect } from "@/components/ui/StyledSelect";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Clock3, Loader2, RefreshCcw, CalendarClock, MessageCircleWarning, FileText, FlaskConical, Stethoscope } from "lucide-react";
import { specialties } from "@/data/mock";
import { classifyPatientContact } from "@/lib/phone";
import { formatServicePrice, servicePricing } from "@/data/service-pricing";

type Appointment = {
  id: string;
  awaitingReschedule?: boolean; scheduleArchived?: boolean; archivedReason?: string; previousAppointmentId?: string; rescheduledToId?: string;
  patient: string;
  status: string;
  specialty: string;
  preferredDate: string;
  preferredPeriod: string;
  preferredTime?: string;
  physician: string;
  reason: string;
  notes: string;
  flowType?: string;
  flowDetails?: string;
  createdAt: string;
  updatedAt: string;
  proposedDate?: string;
  proposedTime?: string;
  rescheduleReason?: string;
  patientAvailability?: string;
  patientAlternativeDate?: string;
  patientAlternativeTime?: string;
  patientResponse?: string;
  answer?: string;
  attendanceSummary?: string;
  attendanceStatus?: string;
  consultationRecords?: Array<{ id: string; type: string; title: string; createdAt: string }>;
};

const fieldClass = "min-h-[44px] w-full rounded-[14px] border border-hpsr-border bg-white px-3 text-sm font-bold text-hpsr-text outline-none focus:border-hpsr-wine";

function formatDate(value: string) {
  if (!value) return "A definir";
  const date = value.includes("T") ? new Date(value) : new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

type PatientAppointmentsView = "scheduled" | "request" | "pending";

function DiscordSchedulingNotice({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`overflow-hidden rounded-[18px] border border-[#b7c5c0] bg-[linear-gradient(135deg,#e8ece8_0%,#dfe7e1_100%)] shadow-[0_6px_16px_rgba(54,79,66,.06)] ${compact ? "p-3.5" : "p-4 sm:p-5"}`}>
      <div className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-[#557567] text-white shadow-sm"><MessageCircleWarning size={21} /></span>
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-[.16em] text-[#4d6b5e]">Orientação</p>
          <h3 className="mt-1 text-base font-black text-blue-950 sm:text-lg">Como funciona o agendamento</h3>
          <p className="mt-1.5 text-xs font-semibold leading-relaxed text-blue-900 sm:text-sm">Peça sua consulta e acompanhe os horários publicados em <strong>Horários do médico</strong>.</p>
          {!compact && <div className="mt-3 rounded-[14px] border border-blue-200 bg-[#f3f0e7] px-3.5 py-3 text-xs leading-relaxed text-blue-800">
            <p className="font-black">Se o Portal pedir seu ID do Discord</p>
            <p className="mt-1"><strong>PC:</strong> abra seu perfil e clique em <strong>“Copiar ID do usuário”</strong>.</p>
            <p className="mt-1"><strong>Celular:</strong> abra seu perfil, role até o final e toque em <strong>“Copiar ID”</strong>.</p>
            <p className="mt-2 font-black text-rose-600">Use o ID numérico. Não use apelido ou nome de usuário.</p>
          </div>}
        </div>
      </div>
    </div>
  );
}

export function PatientAppointmentsPanel({ onSessionExpired, onOpenRecords, view = "scheduled", passport, hasClinicalContact }: { onSessionExpired?: () => void; onOpenRecords?: () => void; view?: PatientAppointmentsView; passport?: string; hasClinicalContact?: boolean }) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [requestFlowType, setRequestFlowType] = useState("Consulta comum");
  const [requestSpecialty, setRequestSpecialty] = useState("");
  const [psychotechnicalNotice, setPsychotechnicalNotice] = useState(false);
  const [discordId, setDiscordId] = useState("");
  const contactClassification = classifyPatientContact(discordId, passport);
  const [capacityAvailable, setCapacityAvailable] = useState<boolean | null>(null);
  const [capacityLoading, setCapacityLoading] = useState(false);
  const requestInFlightRef = useRef<Promise<void> | null>(null);
  const lastLoadedAtRef = useRef(0);
  const onSessionExpiredRef = useRef(onSessionExpired);

  const pendingStatuses = ["aguard", "solicit", "pend", "reagendamento", "justific", "recus", "negad", "não aprovado", "nao aprovado"];
  const visibleAppointments = appointments.filter((appointment) => {
    const normalized = appointment.status.toLowerCase();
    const isPending = appointment.awaitingReschedule || pendingStatuses.some((status) => normalized.includes(status));
    return view === "pending" ? isPending : !isPending;
  });

  useEffect(() => {
    onSessionExpiredRef.current = onSessionExpired;
  }, [onSessionExpired]);

  useEffect(() => {
    if (view !== "request" || !requestSpecialty) { setCapacityAvailable(null); return; }
    let active = true;
    setCapacityLoading(true);
    void fetch(`/api/paciente/capacidade?specialty=${encodeURIComponent(requestSpecialty)}`, { cache: "no-store" })
      .then(async (response) => ({ response, data: await response.json() }))
      .then(({ response, data }) => {
        if (!active) return;
        if (response.status === 401) { onSessionExpiredRef.current?.(); return; }
        setCapacityAvailable(Boolean(response.ok && data.ok && data.available));
      })
      .catch(() => { if (active) setCapacityAvailable(null); })
      .finally(() => { if (active) setCapacityLoading(false); });
    return () => { active = false; };
  }, [requestSpecialty, view]);

  useManualRefresh(`patient-appointments:${passport}`,async()=>{await loadAppointments({force:true});},loading);

  const loadAppointments = useCallback(async ({ silent = false, force = false }: { silent?: boolean; force?: boolean } = {}) => {
    const now = Date.now();
    if (!force && now - lastLoadedAtRef.current < 15000) return;
    if (requestInFlightRef.current) return requestInFlightRef.current;

    const request = (async () => {
      if (!silent) setLoading(true);
      setError("");
      try {
        const response = await fetch(`/api/paciente/consultas${passport ? `?passport=${encodeURIComponent(passport)}` : ""}`, { cache: "no-store" });
        const data = await response.json();
        if (response.status === 401) {
          onSessionExpiredRef.current?.();
          return;
        }
        if (!response.ok || !data.ok) throw new Error(data.error || "Não foi possível carregar as consultas.");
        setAppointments((data.appointments || []).filter((item: Appointment) => item.flowType !== "Exames"));
        lastLoadedAtRef.current = Date.now();
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "Não foi possível carregar as consultas.");
      } finally {
        if (!silent) setLoading(false);
      }
    })();

    requestInFlightRef.current = request;
    try {
      await request;
    } finally {
      requestInFlightRef.current = null;
    }
  }, [passport]);

  useEffect(() => {
    if (view === "request") {
      setLoading(false);
      return;
    }
    void loadAppointments({ force: true });
    const onVisibility = () => {
      if (document.visibilityState === "visible") void loadAppointments({ silent: true });
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [loadAppointments, view]);



  async function submitAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setMessage("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const response = await fetch(`/api/paciente/agendar${passport ? `?passport=${encodeURIComponent(passport)}` : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(form.entries())),
      });
      const data = await response.json();
      if (response.status === 401) { onSessionExpired?.(); return; }
      if (!response.ok || !data.ok) throw new Error(data.error || "Não foi possível solicitar a consulta.");
      setMessage(`Solicitação registrada. Protocolo: ${data.id}`);
      formElement.reset();
      setPsychotechnicalNotice(false);
      setRequestFlowType("Consulta comum");
      setRequestSpecialty("");
      setCapacityAvailable(null);
      setDiscordId("");
      await loadAppointments({ silent: true, force: true });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Não foi possível solicitar a consulta.");
    } finally { setSaving(false); }
  }

  const pendingReschedules = appointments.filter((appointment) => appointment.status === "Reagendamento solicitado");

  return (
    <div className="space-y-4">
      <DiscordSchedulingNotice compact={view !== "request"} />
      {view !== "request" && pendingReschedules.length > 0 && (
        <section className="rounded-[22px] border border-amber-300 bg-[linear-gradient(135deg,#fff9df_0%,#fff4cc_100%)] p-4 shadow-sm sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[15px] bg-amber-600 text-white"><CalendarClock size={21} /></div>
              <div>
                <p className="text-[10px] font-black uppercase tracking-[.16em] text-amber-800">Atualização do agendamento</p>
                <h3 className="mt-1 text-lg font-black text-amber-950">O médico está ajustando seu agendamento</h3>
                <p className="mt-1 text-sm font-semibold leading-relaxed text-amber-900">Você possui {pendingReschedules.length} consulta{pendingReschedules.length === 1 ? "" : "s"} em ajuste. Você não precisa fazer nada aqui. O médico combina o novo horário com você e ele aparece no Portal quando for definido.</p>
              </div>
            </div>
          </div>
        </section>
      )}
      {view !== "request" && <section className="rounded-[18px] border border-hpsr-border bg-[#f5ece3] p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hpsr-border/70 pb-3">
          <div>
            <h3 className="text-base font-black text-hpsr-text">{view === "pending" ? "Pendências" : "Meus agendamentos"}</h3>
            <p className="mt-0.5 text-xs font-semibold text-hpsr-muted">{view === "pending" ? "Avisos e ajustes relacionados às suas consultas." : "Acompanhe horários e respostas da equipe."}</p>
          </div>
          <button type="button" onClick={() => void loadAppointments({ force: true })} className="inline-flex items-center gap-1.5 rounded-[10px] border border-hpsr-border bg-white px-2.5 py-2 text-[11px] font-black text-hpsr-wine"><RefreshCcw size={13} /> Atualizar</button>
        </div>

        {loading ? <div className="flex justify-center py-8"><Loader2 className="animate-spin text-hpsr-wine" /></div> : visibleAppointments.length === 0 ? (
          <p className="mt-4 rounded-[14px] border border-dashed border-hpsr-border bg-[#fffaf4] p-4 text-center text-sm font-semibold text-hpsr-muted">{view === "pending" ? "Nenhuma pendência relacionada às suas consultas." : "Nenhuma consulta marcada no momento."}</p>
        ) : (
          <div className="hpsr-touch-scroll mt-4 max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {visibleAppointments.map((appointment) => {
              const isExpanded = expanded === appointment.id;
              const consultationRecords = appointment.consultationRecords || [];
              const examRecords = consultationRecords.filter((record) => record.type.toLowerCase().includes("exame"));
              const documentRecords = consultationRecords.filter((record) => record.type.toLowerCase().includes("document"));
              const otherRecords = consultationRecords.filter((record) => !record.type.toLowerCase().includes("exame") && !record.type.toLowerCase().includes("document"));
              const hasConsultationSummary = Boolean(appointment.attendanceSummary || consultationRecords.length > 0 || ["Realizada", "Concluída"].includes(appointment.status));
              return (
                <article key={appointment.id} className="rounded-[16px] border border-hpsr-border bg-[#eee2d6] p-3">
                  <button type="button" onClick={() => setExpanded(isExpanded ? null : appointment.id)} className="flex w-full items-center justify-between gap-3 text-left">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-black text-hpsr-text">{specialtyLabel(appointment.specialty)}</p>
                      <p className="mt-1 text-xs font-semibold text-hpsr-muted">{formatDate(appointment.proposedDate || appointment.preferredDate)} · {(appointment.proposedTime || appointment.preferredTime) ? `às ${appointment.proposedTime || appointment.preferredTime}` : (appointment.preferredPeriod || "Horário a definir")}</p>
                      <p className="mt-1 text-[11px] font-semibold text-hpsr-muted">{appointment.physician || "Médico a definir"}</p>
                      <p className="mt-1 text-[11px] font-black uppercase tracking-[0.1em] text-hpsr-wineLight">{appointment.flowType || "Consulta comum"}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2"><span className="rounded-full bg-[#f1dfcd] px-2.5 py-1 text-[10px] font-black text-hpsr-wine">{appointment.scheduleArchived ? "Histórico · " : ""}{appointment.awaitingReschedule ? "Aguardando novo horário" : appointment.status}</span>{isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</div>
                  </button>
                  {isExpanded && <div className="mt-3 grid gap-2 border-t border-hpsr-border pt-3 text-xs font-semibold text-hpsr-muted sm:grid-cols-2"><p><strong className="text-hpsr-text">Protocolo:</strong> {appointment.id}</p><p><strong className="text-hpsr-text">Médico:</strong> {appointment.physician}</p><p className="sm:col-span-2"><strong className="text-hpsr-text">Motivo:</strong> {appointment.reason || "Não informado"}</p>{["Acompanhamento", "Outros"].includes(appointment.flowType || "") && appointment.flowDetails && <p className="sm:col-span-2"><strong className="text-hpsr-text">Objetivo informado:</strong> {appointment.flowDetails}</p>}{appointment.notes && <p className="sm:col-span-2"><strong className="text-hpsr-text">Observações:</strong> {appointment.notes}</p>}{hasConsultationSummary && (
                    <div className="sm:col-span-2 overflow-hidden rounded-[18px] border border-hpsr-border bg-[#f7f0e8] shadow-[0_7px_18px_rgba(76,31,18,.06)]">
                      <div className="flex items-start gap-3 border-b border-hpsr-border bg-[linear-gradient(135deg,#fff8f1_0%,#fffdf9_100%)] p-3.5 sm:p-4">
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] bg-hpsr-wine text-white"><Stethoscope size={19} /></span>
                        <div className="min-w-0">
                          <p className="text-[10px] font-black uppercase tracking-[.14em] text-hpsr-wineLight">Resumo da consulta</p>
                          <p className="mt-1 text-xs font-semibold leading-relaxed text-hpsr-muted">Veja o que foi registrado neste atendimento.</p>
                        </div>
                      </div>

                      <div className="space-y-3 p-3.5 sm:p-4">
                        <section className="rounded-[14px] border border-hpsr-border bg-[#eee2d6] p-3">
                          <p className="text-[10px] font-black uppercase tracking-[.12em] text-hpsr-wineLight">Consulta</p>
                          {appointment.attendanceSummary ? (
                            <p className="mt-2 text-xs font-semibold leading-relaxed text-hpsr-text">{appointment.attendanceSummary}</p>
                          ) : (
                            <p className="mt-2 text-[11px] font-semibold leading-relaxed text-hpsr-muted">{["Realizada", "Concluída"].includes(appointment.status) ? "Consulta finalizada. Os registros feitos neste atendimento aparecem abaixo." : "Os registros deste atendimento aparecem abaixo conforme forem liberados."}</p>
                          )}
                        </section>

                        <div className="grid gap-3 lg:grid-cols-2">
                          <section className="rounded-[14px] border border-blue-200 bg-blue-50/60 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-blue-700 text-white"><FlaskConical size={15} /></span>
                                <div>
                                  <p className="text-xs font-black text-blue-950">Exames</p>
                                  <p className="text-[10px] font-semibold text-blue-700">Feitos nesta consulta</p>
                                </div>
                              </div>
                              <span className="rounded-full bg-white px-2 py-1 text-[10px] font-black text-blue-700">{examRecords.length}</span>
                            </div>
                            <div className="mt-3 space-y-2">
                              {examRecords.length ? examRecords.map((record) => (
                                <div key={record.id} className="flex items-center justify-between gap-3 rounded-[11px] border border-blue-100 bg-white px-3 py-2">
                                  <p className="min-w-0 truncate text-[11px] font-black text-hpsr-text">{record.title}</p>
                                  <button type="button" onClick={(event) => { event.stopPropagation(); onOpenRecords?.(); }} className="shrink-0 rounded-[9px] border border-blue-200 bg-blue-50 px-2 py-1 text-[9px] font-black text-blue-700">Ver resultado</button>
                                </div>
                              )) : <p className="rounded-[11px] border border-dashed border-blue-200 bg-white/70 px-3 py-2.5 text-[10px] font-semibold leading-relaxed text-blue-700">Nenhum exame foi registrado nesta consulta.</p>}
                            </div>
                          </section>

                          <section className="rounded-[14px] border border-amber-200 bg-amber-50/60 p-3">
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-amber-600 text-white"><FileText size={15} /></span>
                                <div>
                                  <p className="text-xs font-black text-amber-950">Documentos</p>
                                  <p className="text-[10px] font-semibold text-amber-700">Gerados neste atendimento</p>
                                </div>
                              </div>
                              <span className="rounded-full bg-white px-2 py-1 text-[10px] font-black text-amber-700">{documentRecords.length}</span>
                            </div>
                            <div className="mt-3 space-y-2">
                              {documentRecords.length ? documentRecords.map((record) => (
                                <div key={record.id} className="flex items-center justify-between gap-3 rounded-[11px] border border-amber-100 bg-white px-3 py-2">
                                  <p className="min-w-0 truncate text-[11px] font-black text-hpsr-text">{record.title}</p>
                                  <button type="button" onClick={(event) => { event.stopPropagation(); onOpenRecords?.(); }} className="shrink-0 rounded-[9px] border border-amber-200 bg-amber-50 px-2 py-1 text-[9px] font-black text-amber-800">Ver documento</button>
                                </div>
                              )) : <p className="rounded-[11px] border border-dashed border-amber-200 bg-white/70 px-3 py-2.5 text-[10px] font-semibold leading-relaxed text-amber-700">Nenhum documento foi registrado nesta consulta.</p>}
                            </div>
                          </section>
                        </div>

                        {otherRecords.length > 0 && (
                          <section className="rounded-[14px] border border-hpsr-border bg-white p-3">
                            <p className="text-[10px] font-black uppercase tracking-[.12em] text-hpsr-wineLight">Outros registros</p>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                              {otherRecords.map((record) => (
                                <button key={record.id} type="button" onClick={(event) => { event.stopPropagation(); onOpenRecords?.(); }} className="flex items-center justify-between gap-2 rounded-[11px] border border-hpsr-border bg-[#fffaf4] px-3 py-2 text-left">
                                  <span className="min-w-0 truncate text-[11px] font-black text-hpsr-text">{record.title}</span>
                                  <span className="shrink-0 text-[9px] font-black text-hpsr-wine">Ver</span>
                                </button>
                              ))}
                            </div>
                          </section>
                        )}
                      </div>
                    </div>
                  )}{appointment.scheduleArchived && <p className="sm:col-span-2 rounded-xl border border-hpsr-border bg-white p-3">Horário anterior encerrado: {appointment.archivedReason}. O novo agendamento possui um registro separado.</p>}{appointment.awaitingReschedule && <p className="sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50 p-3">O horário anterior foi encerrado. Aguarde o contato do médico para combinar uma nova data.</p>}{appointment.answer && <div className={`sm:col-span-2 rounded-[14px] border p-3 ${appointment.status.toLowerCase().includes("recus") ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-950"}`}><p className="font-black">Resposta da equipe</p><p className="mt-1 leading-relaxed">{appointment.answer}</p></div>}{appointment.status === "Reagendamento solicitado" && (
                    <div className="sm:col-span-2 mt-2 rounded-[18px] border border-amber-300 bg-amber-50 p-4">
                      <p className="font-black text-amber-950"><CalendarClock className="mr-2 inline" size={16}/>Ajuste de agendamento em andamento</p>
                      <p className="mt-2 text-xs font-semibold leading-relaxed text-amber-900">Você não precisa escolher outro horário pelo Portal. O médico combina o novo horário com você pelo Discord ou dentro do RP.</p>
                      {appointment.rescheduleReason && <p className="mt-3 rounded-[12px] border border-amber-200 bg-white px-3 py-2 text-xs font-semibold text-amber-900"><strong>Orientação:</strong> {appointment.rescheduleReason}</p>}
                    </div>
                  )}</div>}
                </article>
              );
            })}
          </div>
        )}
      </section>}

      {view === "request" && <section className="rounded-[18px] border border-hpsr-border bg-[#f5ece3] p-3.5 sm:p-4">
        <div className="border-b border-hpsr-border/70 pb-3">
          <h3 className="text-base font-black text-hpsr-text">Solicitar consulta</h3>
          <p className="mt-1 text-xs font-semibold leading-relaxed text-hpsr-muted">Aqui você pede uma nova consulta. Isso não marca um horário na hora. Se você já faz acompanhamento, veja Meus agendamentos e Horários do médico.</p>
        </div>
        <form onSubmit={submitAppointment} onChange={(event) => {
          const values = new FormData(event.currentTarget);
          const objective = `${values.get("reason") || ""} ${values.get("flowDetails") || ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
          setPsychotechnicalNotice(/psico[\s-]*tecnic/.test(objective));
        }} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-black text-hpsr-muted">Nome do paciente<input name="patient" required className={`${fieldClass} mt-1.5`} /></label>
          <label className="text-xs font-black text-hpsr-muted">Especialidade<StyledSelect name="specialty" required value={requestSpecialty} onChange={(event) => setRequestSpecialty(event.target.value)} className={`${fieldClass} mt-1.5`}><option value="" disabled>Selecione</option>{specialties.map((item) => <option key={item} value={item}>{specialtyLabel(item)}</option>)}</StyledSelect></label>
          <label className="text-xs font-black text-hpsr-muted sm:col-span-2">Tipo de consulta
            <StyledSelect name="flowType" required value={requestFlowType} onChange={(event) => setRequestFlowType(event.target.value)} className={`${fieldClass} mt-1.5`}>
              <option>Consulta comum</option>
              <option value="Acompanhamento">Acompanhamento</option>
            </StyledSelect>
            <span className="mt-1.5 block text-[11px] font-semibold leading-relaxed text-hpsr-muted">Escolha “Consulta comum” para um atendimento isolado ou “Acompanhamento” para um processo com retornos, como pré-natal ou fertilização. Exames têm uma área própria.</span>
          </label>
          {requestFlowType === "Acompanhamento" && (
            <label className="text-xs font-black text-hpsr-muted sm:col-span-2">Qual acompanhamento você precisa?
              <textarea name="flowDetails" required rows={3} placeholder="Ex.: pré-natal, fertilização ou outro acompanhamento contínuo." className={`${fieldClass} mt-1.5 py-3`} />
            </label>
          )}
          {requestSpecialty && <div className={`sm:col-span-2 rounded-[14px] border px-3.5 py-3 ${capacityAvailable === false ? "border-rose-200 bg-rose-50" : "border-emerald-200 bg-emerald-50"}`}>
            <p className={`text-xs font-black ${capacityAvailable === false ? "text-rose-800" : "text-emerald-800"}`}>{capacityLoading ? "Consultando vagas..." : capacityAvailable === false ? "Sem vagas no momento" : capacityAvailable === true ? "Há profissional com vaga" : "Disponibilidade será confirmada ao enviar"}</p>
            <p className={`mt-1 text-[11px] font-semibold ${capacityAvailable === false ? "text-rose-700" : "text-emerald-700"}`}>{capacityAvailable === false ? "Esta especialidade está com a capacidade preenchida e não receberá novos pedidos agora." : "A solicitação será mostrada somente aos profissionais elegíveis dessa especialidade."}</p>
          </div>}
          <div className="sm:col-span-2 rounded-[16px] border border-hpsr-border bg-[#eee2d6] p-3.5">
            <p className="text-xs font-black text-hpsr-text">Valores da consulta</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <div className="rounded-[12px] border border-hpsr-border bg-white px-3 py-2.5"><p className="text-[11px] font-semibold text-hpsr-muted">Consulta especializada</p><p className="mt-0.5 text-sm font-black text-hpsr-text">{formatServicePrice(servicePricing.specialistConsultation)}</p></div>
              <div className="rounded-[12px] border border-hpsr-border bg-white px-3 py-2.5"><p className="text-[11px] font-semibold text-hpsr-muted">Psicologia e Psiquiatria</p><p className="mt-0.5 text-sm font-black text-hpsr-text">{formatServicePrice(servicePricing.psychologyConsultation)}</p></div>
            </div>
            <p className="mt-2 text-[11px] font-semibold leading-relaxed text-hpsr-muted">Exames e outros serviços são cobrados à parte. Convênios podem alterar o valor final.</p>
          </div>
          <div className="sm:col-span-2 rounded-[16px] border border-amber-200 bg-amber-50 px-3.5 py-3">
            <p className="text-xs font-black text-amber-950">Este é só um pedido de consulta</p>
            <p className="mt-1 text-[11px] font-semibold leading-relaxed text-amber-900">Você ainda não está marcando um horário. Depois do aceite, o médico combina o atendimento com você.</p>
          </div>
          <div className={`sm:col-span-2 rounded-[16px] border px-3.5 py-3 ${hasClinicalContact ? "border-emerald-200 bg-emerald-50" : "border-blue-200 bg-blue-50"}`}>
            <p className={`text-xs font-black ${hasClinicalContact ? "text-emerald-800" : "text-blue-900"}`}>{hasClinicalContact ? "Contato cadastrado" : "Informe um contato"}</p>
            <p className={`mt-1 text-[11px] font-semibold leading-relaxed ${hasClinicalContact ? "text-emerald-700" : "text-blue-800"}`}>{hasClinicalContact ? "A equipe já possui um contato. Se quiser atualizar, informe abaixo o ID do seu perfil do Discord ou o telefone da cidade." : "Informe o ID numérico do seu perfil do Discord ou o telefone da cidade. O sistema identifica automaticamente onde salvar."}</p>
          </div>
          <label className="text-xs font-black text-hpsr-muted sm:col-span-2">Discord ou telefone da cidade {hasClinicalContact ? "(opcional)" : "para contato"}
            <input name="discordId" inputMode="numeric" required={!hasClinicalContact} value={discordId} onChange={(event) => setDiscordId(event.target.value)} placeholder="ID do Discord ou (055) 000-000" className={`${fieldClass} mt-1.5`} />
            {contactClassification.kind === "passport" ? <span className="mt-1.5 block rounded-[10px] border border-rose-200 bg-rose-50 px-2.5 py-2 text-[11px] font-black text-rose-700">Esse número é o seu passaporte/ID da cidade. Informe o ID do seu perfil do Discord ou o telefone da cidade.</span> : contactClassification.kind === "city_phone" ? <span className="mt-1.5 block text-[11px] font-semibold text-emerald-700">Telefone reconhecido: {contactClassification.value}</span> : <span className="mt-1.5 block text-[11px] font-semibold leading-relaxed text-hpsr-muted">No Discord, use o ID numérico do seu perfil/usuário. Não use o passaporte da cidade.</span>}
          </label>
          <label className="text-xs font-black text-hpsr-muted sm:col-span-2">Por que você precisa da consulta?<textarea name="reason" required rows={4} placeholder="Conte em poucas palavras por que você precisa da consulta." className={`${fieldClass} mt-1.5 py-3`} /></label>
          {psychotechnicalNotice && <p role="status" aria-live="polite" className="sm:col-span-2 rounded-[12px] border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs font-semibold leading-relaxed text-amber-950">Para realizar um psicotécnico, solicite um <strong>exame</strong> na opção <strong>“Pedir um exame”</strong>. Este aviso não impede o envio da consulta.</p>}
          <label className="text-xs font-black text-hpsr-muted sm:col-span-2">Observações<textarea name="notes" rows={3} className={`${fieldClass} mt-1.5 py-3`} /></label>
          {message && <p className="sm:col-span-2 rounded-[12px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800"><CheckCircle2 className="mr-2 inline" size={16} />{message}</p>}
          {error && <p className="sm:col-span-2 rounded-[12px] border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-bold text-rose-800">{error}</p>}
          <button disabled={saving || capacityLoading || capacityAvailable === false || contactClassification.kind === "passport"} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[14px] bg-hpsr-wine px-4 text-sm font-black text-white disabled:opacity-50 sm:col-span-2">{saving ? <Loader2 className="animate-spin" size={17} /> : <Clock3 size={17} />} Enviar pedido</button>
        </form>
      </section>}
    </div>
  );
}
