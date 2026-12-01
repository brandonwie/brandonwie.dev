---
title: LLM Fine-Tuning Strategies
description: >-
  A practical decision framework for choosing between prompt engineering, RAG,
  and LoRA fine-tuning when building LLM-powered applications.
date: 2026-03-29T00:00:00.000Z
updated: "2026-04-06"
tags:
  - ai-ml
  - fine-tuning
  - llm
category: ai-ml
draft: false
lang: en
expanded: true
references:
  - url: 'https://arxiv.org/abs/2305.18290'
    title: >-
      Direct Preference Optimization: Your Language Model is Secretly a Reward
      Model
    type: authoritative
  - url: 'https://huggingface.co/docs/peft/conceptual_guides/lora'
    title: 'LoRA: Low-Rank Adaptation of Large Language Models'
    type: official
  - url: 'https://arxiv.org/abs/2306.01708'
    title: 'TIES-Merging: Resolving Interference When Merging Models'
    type: authoritative
  - url: 'https://github.com/arcee-ai/mergekit'
    title: mergekit — Tools for merging pretrained language models
    type: official
source_content_hash: 9cdcfe66a5c6355c5d68bd9930878614f82d8a9694c4f9c2b3157b41ce0fedf3
---

When you build an LLM-powered feature, start with prompt engineering. Add retrieval-augmented generation (RAG) if the model needs more context. Consider LoRA fine-tuning when both approaches fall short.

## The three customization layers

Each layer builds on the one before it. Try the first two before investing in fine-tuning.

**Layer 1. Prompt engineering.** Start with system prompts, few-shot examples, and chain-of-thought reasoning. This layer needs no additional training or infrastructure.

**Layer 2. Context retrieval with RAG.** Retrieve relevant context (documents, user history, golden examples) and inject it into the prompt. The prompt changes at inference time, so there is still no training cost.

**Layer 3 — LoRA Fine-Tuning:** Train task-specific adapters that modify the model's weights. This is where you need labeled data, training infrastructure, and a clear evaluation pipeline.

## Choosing a fine-tuning approach

When you do reach Layer 3, the choice of method depends on your data and team size:

| Approach                                 | Data Needed                              | Compute               | When to Use                               |
| ---------------------------------------- | ---------------------------------------- | --------------------- | ----------------------------------------- |
| **SFT** (Supervised Fine-Tuning)         | (input, target) pairs                    | Low                   | When you have gold-standard outputs       |
| **DPO** (Direct Preference Optimization) | (input, preferred, rejected) triplets    | Medium                | When you have user corrections or ratings |
| **RLHF** (PPO)                           | Ratings → reward model → policy gradient | High                  | At scale with 1000+ rated examples        |
| **Few-shot** (in-context)                | 2-5 examples in prompt                   | Zero (inference only) | Quick wins before any training            |

For solo developers and small teams, **DPO beats RLHF**. DPO uses preference pairs directly — "this output is better than that output" — without training a separate reward model. RLHF requires a full reward model plus PPO policy gradient optimization. The compute and data requirements are significantly higher for marginal gains at small scale.

## Where training signals come from

For a system with user reviews (edit corrections) and user ratings (0-N scale), the data maps cleanly to fine-tuning methods:

- **Review diffs → SFT or DPO:** User edits provide (input, corrected_output) pairs for SFT. Combined with the original LLM output, they also provide (input, preferred=user_edit, rejected=llm_output) triplets for DPO.
- **Ratings → DPO preference pairs:** For the same input context, a rating-3 output is preferred over a rating-0 output. You need roughly 200+ pairs for DPO to show improvement.
- **Golden set promotion:** High-rated outputs (rating 3/3) can be promoted to a golden set for SFT or for Layer 2 few-shot prompting.

## LoRA multi-task architecture

Instead of deploying N separate fine-tuned models, use one base model with task-specific LoRA adapters:

```text
Base Model (frozen, shared)
    ├── LoRA Adapter A: Summarization (trained on review corrections)
    ├── LoRA Adapter B: Recommendations (trained on rating preference pairs)
    └── LoRA Adapter C: Intent Classification (trained on intent corrections)

Same GPU memory as 1 model. Hot-swap adapters per request.
```

This is how companies like Anyscale and Predibase serve hundreds of fine-tuned models on shared GPU infrastructure. LoRA trains only ~1-5% of parameters, so adapters are small and fast to swap.

## TIES merging with one adapter per task and one at inference

When your runtime can only load one adapter — Ollama supports one LoRA per Modelfile, and a NAS has limited RAM for multiple model instances. You can merge task-specific adapters into one:

```text
TRAINING (isolated, per-task):
  LoRA A: Classification  ─┐
  LoRA B: Summarization   ─┤─→ TIES-Merge ─→ Single merged LoRA
  LoRA C: Recommendation  ─┘

SERVING (single process):
  Ollama base model + merged LoRA = one process, ~5 GB
```

Per-task training is industry standard (OpenAI, Google Vertex AI, HuggingFace PEFT all recommend it) because data distributions differ per task, optimal hyperparameters differ, and you want independent evaluation and rollback for each task.

**TIES-Merging** (Yadav et al., 2023) resolves parameter conflicts when combining adapters by trimming redundant parameters, resolving sign conflicts, and merging only the agreed-upon directions. HuggingFace's `mergekit` implements TIES, DARE, and linear merge methods. If the merged adapter regresses more than 5% on any eval metric, revert to the previous merge and retrain the offending task's LoRA.

## Layer 2 uses feedback before fine-tuning

Most ML systems have an open feedback loop: user ratings are captured and measured, but never fed back into the model. Layer 2 closes this gap using prompt engineering alone — no training infrastructure needed.

The pattern is **few-shot from golden set**:

1. Capture user feedback (ratings 0-3, corrections)
2. Promote excellent examples (rating 3) to a golden set
3. At inference, query the golden set for examples matching the current input's context
4. Inject those examples as few-shot demonstrations in the prompt
5. Skip input-intent combinations that users consistently rate poorly

This is retrieval-augmented generation applied to the prompt itself — using your own users' validated feedback as in-context learning examples. Layer 2 often provides significant quality gains on its own and ships independently of Layer 3.

## Cascade and multimodal approaches

One important architectural distinction: if you convert audio, images, or links to text before processing with an LLM, you have a **cascade architecture**, not a multimodal one.

```text
CASCADE (what most projects actually need):
  Audio → STT model (Whisper) ─┐
  Image → OCR model (Tesseract) ├→ Text → LLM (text-only) → Output
  Link  → HTTP fetch + extract  ─┘
  Fine-tuning: standard text-to-text SFT/DPO

MULTIMODAL (when you genuinely need it):
  Audio ─┐
  Image  ├→ Multimodal LLM (GPT-4V, Gemini Vision) → Output
  Text   ─┘
  Fine-tuning: requires multimodal training data, vision/audio encoders
```

Most resource-constrained projects should use the cascade approach. You get multimodal capability without multimodal training cost.

## Fine-tuning ties the adapter to one model

LoRA adapters only work on the exact foundation model they were trained on. The tokenizer (token IDs differ between models), weight dimensions, and layer architecture are all model-specific. If you switch base models, every adapter must be retrained from scratch.

This is why the three-layer approach matters: Layers 1 and 2 (prompt engineering and RAG) are model-portable. Layer 3 (LoRA) is model-locked. Your training data (ChatML JSONL format) survives model changes even if the adapters do not.

## Start with prompts and RAG

Do not jump to fine-tuning. Exhaust prompt engineering and RAG first — they are cheaper, faster to iterate, and portable across models. When you do fine-tune, use LoRA for parameter efficiency, DPO over RLHF for small teams, and TIES-Merging when your runtime can only serve one adapter. The investment in Layer 3 should be justified by clear evidence that Layers 1 and 2 are not sufficient.
