const { sendCrmEmail } = require('./emailSender');
const { applyMergeTags, isLikelyHtml } = require('./crmEmailMarketingRoutes');

const WORKFLOW_INCLUDE = {
  steps: { orderBy: { stepOrder: 'asc' } },
  enrollments: {
    orderBy: { enrolledAt: 'desc' },
    include: {
      leadRef: {
        include: {
          companyRef: { select: { id: true, name: true } },
          assignedTo: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true } }
        }
      }
    }
  }
};

const STARTER_STEPS = [
  {
    stepOrder: 1,
    title: 'Day 0: Welcome & Discovery Intro',
    actionType: 'Email',
    delayDays: 0,
    subject: 'Quick introduction for {{name}} at {{company}}',
    body:
      'Hi {{name}},\n\nThank you for connecting with us! We would love to understand your requirements at {{company}} and share how we can help.\n\nLet us know when would be a good time for a 15-minute discovery call.\n\nBest regards,\nSpagylo Team',
    targetStage: 'Contacted'
  },
  {
    stepOrder: 2,
    title: 'Day 2: Discovery Call & Requirement Follow-Up',
    actionType: 'Call',
    delayDays: 2,
    subject: 'Discovery call with {{name}} ({{company}})',
    body: 'Call lead to qualify budget, timeline, and technical requirements.',
    targetStage: 'Qualified'
  },
  {
    stepOrder: 3,
    title: 'Day 5: Cost Estimation & Case Study Email',
    actionType: 'Email',
    delayDays: 3,
    subject: 'Tailored estimation & next steps for {{company}}',
    body:
      'Hi {{name}},\n\nFollowing up on our discussion for {{company}}. Please let us know if you would like a detailed cost estimation and rollout timeline.\n\nWarm regards,\nSpagylo Team',
    targetStage: 'Proposal Sent'
  }
];

async function executeEnrollmentStep(prisma, enrollment, actingUser) {
  const workflow = await prisma.crmNurturingWorkflow.findUnique({
    where: { id: enrollment.workflowId },
    include: { steps: { orderBy: { stepOrder: 'asc' } } }
  });
  const lead = await prisma.crmLead.findUnique({
    where: { id: enrollment.leadId },
    include: { companyRef: { select: { name: true } } }
  });
  if (!workflow || !lead) {
    throw new Error('Workflow or Lead no longer exists');
  }

  // Stop nurturing if Lead is already Converted or Lost
  if (lead.stage === 'Converted' || lead.stage === 'Lost') {
    return prisma.crmNurturingEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: lead.stage === 'Converted' ? 'Converted' : 'Completed',
        lastExecutedAt: new Date(),
        lastLog: `Stopped automatically because lead stage is ${lead.stage}`
      },
      include: WORKFLOW_INCLUDE.enrollments.include
    });
  }

  const orderedSteps = workflow.steps || [];
  const step = orderedSteps.find((s) => s.stepOrder === enrollment.currentStepOrder);
  if (!step) {
    return prisma.crmNurturingEnrollment.update({
      where: { id: enrollment.id },
      data: {
        status: 'Completed',
        lastExecutedAt: new Date(),
        lastLog: 'All workflow steps completed'
      },
      include: WORKFLOW_INCLUDE.enrollments.include
    });
  }

  const ctx = {
    name: lead.name,
    company: lead.companyRef?.name || lead.company || '',
    designation: '',
    email: lead.email || ''
  };
  const ownerId = actingUser?.id || lead.assignedToId || null;
  const actorName = actingUser
    ? actingUser.fullName || `${actingUser.firstName || ''} ${actingUser.lastName || ''}`.trim() || actingUser.email || 'Admin'
    : 'Nurturing Automation';

  let stepLog = '';
  let resolvedSubject = step.subject || step.title;
  let resolvedBody = step.body || '';

  if (step.templateId) {
    const tpl = await prisma.crmEmailTemplate.findUnique({ where: { id: step.templateId } }).catch(() => null);
    if (tpl) {
      if (!resolvedSubject) resolvedSubject = tpl.subject;
      if (!resolvedBody) resolvedBody = tpl.htmlBody || tpl.textBody || '';
    }
  }

  const finalSubject = applyMergeTags(resolvedSubject, ctx);
  const finalBody = applyMergeTags(resolvedBody, ctx);

  if (step.actionType === 'Email') {
    if (!lead.email) {
      stepLog = `Skipped email "${step.title}" (Lead has no email address)`;
    } else {
      const settings = await prisma.crmSetting.findUnique({ where: { id: 'default' } }).catch(() => null);
      await sendCrmEmail({
        to: lead.email,
        subject: finalSubject,
        ...(isLikelyHtml(finalBody) ? { bodyHtml: finalBody } : { bodyText: finalBody }),
        fromName: settings?.smtpFromName || settings?.companyName || actorName,
        fromEmail: settings?.smtpFromEmail || actingUser?.email,
        replyTo: actingUser?.email,
        companyName: settings?.companyName || 'Spagylo CRM',
        brandColor: settings?.brandColor || '#2563eb'
      });

      await prisma.crmActivity.create({
        data: {
          type: 'Email',
          subject: `[Nurture: ${workflow.name}] ${finalSubject}`,
          description: `Step ${step.stepOrder} sent to ${lead.email}:\n${finalBody}`,
          leadId: lead.id,
          companyId: lead.companyId || null,
          ownerId,
          createdBy: actorName,
          completed: true,
          completedAt: new Date()
        }
      });
      stepLog = `Sent Step ${step.stepOrder} Email to ${lead.email}`;
    }
  } else if (step.actionType === 'Call' || step.actionType === 'Task' || step.actionType === 'Meeting') {
    const due = new Date();
    due.setDate(due.getDate() + 1);
    await prisma.crmActivity.create({
      data: {
        type: step.actionType,
        subject: `[Nurture: ${workflow.name}] ${finalSubject || step.title}`,
        description: finalBody || `Follow up with ${lead.name}`,
        dueDate: due,
        completed: false,
        leadId: lead.id,
        companyId: lead.companyId || null,
        ownerId,
        createdBy: actorName
      }
    });
    stepLog = `Scheduled Step ${step.stepOrder} ${step.actionType}: ${finalSubject || step.title}`;
  } else if (step.actionType === 'StageUpdate') {
    stepLog = `Updated lead stage via Step ${step.stepOrder}`;
  }

  if (step.targetStage && lead.stage !== 'Converted' && lead.stage !== 'Lost') {
    await prisma.crmLead.update({
      where: { id: lead.id },
      data: { stage: step.targetStage }
    });
  }

  const nextStep = orderedSteps.find((s) => s.stepOrder > step.stepOrder);
  const now = new Date();
  let nextRunAt = null;
  if (nextStep) {
    nextRunAt = new Date(now);
    nextRunAt.setDate(nextRunAt.getDate() + Math.max(0, Number(nextStep.delayDays) || 0));
  }

  return prisma.crmNurturingEnrollment.update({
    where: { id: enrollment.id },
    data: {
      currentStepOrder: nextStep ? nextStep.stepOrder : step.stepOrder,
      status: nextStep ? 'Active' : 'Completed',
      nextRunAt,
      lastExecutedAt: now,
      lastLog: nextStep ? stepLog : `${stepLog} • Sequence Completed`
    },
    include: WORKFLOW_INCLUDE.enrollments.include
  });
}

async function autoEnrollLeadInWorkflows(prisma, lead) {
  if (!lead || lead.stage === 'Converted' || lead.stage === 'Lost') return 0;
  try {
    const workflows = await prisma.crmNurturingWorkflow.findMany({
      where: { isActive: true, autoEnrollNewLeads: true },
      include: { steps: { orderBy: { stepOrder: 'asc' } } }
    });
    let enrolled = 0;
    for (const wf of workflows) {
      if (wf.profileTierFilter && wf.profileTierFilter !== 'All' && (lead.profileTier || 'Standard') !== wf.profileTierFilter) {
        continue;
      }
      if (wf.sourceFilter && wf.sourceFilter !== 'All' && (lead.source || 'Website') !== wf.sourceFilter) {
        continue;
      }
      const firstStep = (wf.steps || [])[0];
      const nextRunAt = new Date();
      if (firstStep && firstStep.delayDays > 0) {
        nextRunAt.setDate(nextRunAt.getDate() + firstStep.delayDays);
      }
      await prisma.crmNurturingEnrollment.upsert({
        where: { workflowId_leadId: { workflowId: wf.id, leadId: lead.id } },
        update: {},
        create: {
          workflowId: wf.id,
          leadId: lead.id,
          status: 'Active',
          currentStepOrder: firstStep ? firstStep.stepOrder : 1,
          nextRunAt,
          lastLog: `Auto-enrolled when lead entered (${lead.source || 'Website'})`
        }
      });
      enrolled += 1;
    }
    return enrolled;
  } catch (e) {
    console.warn('Auto-enroll nurturing workflow warning:', e.message);
    return 0;
  }
}

async function processDueNurturingSteps(prisma) {
  try {
    const now = new Date();
    const dueEnrollments = await prisma.crmNurturingEnrollment.findMany({
      where: {
        status: 'Active',
        nextRunAt: { lte: now },
        workflowRef: { isActive: true }
      },
      take: 25
    });
    for (const enr of dueEnrollments) {
      try {
        await executeEnrollmentStep(prisma, enr, null);
      } catch (err) {
        await prisma.crmNurturingEnrollment.update({
          where: { id: enr.id },
          data: { lastLog: `Auto-run error: ${err.message}` }
        }).catch(() => {});
      }
    }
  } catch (e) {
    // non-fatal background tick
  }
}

function attachNurturingRoutes(router, prisma) {
  router.get('/nurturing/workflows', async (req, res) => {
    try {
      let workflows = await prisma.crmNurturingWorkflow.findMany({
        orderBy: { createdAt: 'desc' },
        include: WORKFLOW_INCLUDE
      });
      if (workflows.length === 0) {
        await prisma.crmNurturingWorkflow.create({
          data: {
            name: 'Possible Leads 3-Step Nurture Sequence',
            description: 'Automated 5-day outreach sequence: Welcome email, discovery call task, and cost estimation follow-up.',
            isActive: true,
            triggerType: 'manual',
            profileTierFilter: 'All',
            sourceFilter: 'All',
            stageFilter: 'All',
            autoEnrollNewLeads: false,
            createdById: req.crmUser.id,
            steps: { create: STARTER_STEPS }
          }
        });
        workflows = await prisma.crmNurturingWorkflow.findMany({
          orderBy: { createdAt: 'desc' },
          include: WORKFLOW_INCLUDE
        });
      }
      res.json(workflows);
    } catch (err) {
      console.error('GET /api/crm/nurturing/workflows error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/nurturing/workflows', async (req, res) => {
    try {
      const {
        name,
        description,
        isActive,
        triggerType,
        profileTierFilter,
        sourceFilter,
        stageFilter,
        autoEnrollNewLeads,
        steps
      } = req.body || {};
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'Workflow name is required' });
      }
      const normalizedSteps =
        Array.isArray(steps) && steps.length > 0
          ? steps.map((s, idx) => ({
              stepOrder: idx + 1,
              title: String(s.title || `Step ${idx + 1}`).trim(),
              actionType: s.actionType || 'Email',
              delayDays: Math.max(0, Number(s.delayDays) || 0),
              templateId: s.templateId || null,
              subject: s.subject || null,
              body: s.body || null,
              targetStage: s.targetStage || null
            }))
          : STARTER_STEPS;

      const created = await prisma.crmNurturingWorkflow.create({
        data: {
          name: String(name).trim(),
          description: description ? String(description).trim() : null,
          isActive: isActive !== undefined ? Boolean(isActive) : true,
          triggerType: triggerType || 'manual',
          profileTierFilter: profileTierFilter || 'All',
          sourceFilter: sourceFilter || 'All',
          stageFilter: stageFilter || 'All',
          autoEnrollNewLeads: Boolean(autoEnrollNewLeads),
          createdById: req.crmUser.id,
          steps: { create: normalizedSteps }
        },
        include: WORKFLOW_INCLUDE
      });
      res.status(201).json(created);
    } catch (err) {
      console.error('POST /api/crm/nurturing/workflows error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/nurturing/workflows/:id', async (req, res) => {
    try {
      const {
        name,
        description,
        isActive,
        triggerType,
        profileTierFilter,
        sourceFilter,
        stageFilter,
        autoEnrollNewLeads,
        steps
      } = req.body || {};

      const updated = await prisma.$transaction(async (tx) => {
        if (Array.isArray(steps)) {
          await tx.crmNurturingStep.deleteMany({ where: { workflowId: req.params.id } });
          if (steps.length > 0) {
            await tx.crmNurturingStep.createMany({
              data: steps.map((s, idx) => ({
                workflowId: req.params.id,
                stepOrder: idx + 1,
                title: String(s.title || `Step ${idx + 1}`).trim(),
                actionType: s.actionType || 'Email',
                delayDays: Math.max(0, Number(s.delayDays) || 0),
                templateId: s.templateId || null,
                subject: s.subject || null,
                body: s.body || null,
                targetStage: s.targetStage || null
              }))
            });
          }
        }
        return tx.crmNurturingWorkflow.update({
          where: { id: req.params.id },
          data: {
            ...(name !== undefined ? { name: String(name).trim() } : {}),
            ...(description !== undefined ? { description: description ? String(description).trim() : null } : {}),
            ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
            ...(triggerType !== undefined ? { triggerType } : {}),
            ...(profileTierFilter !== undefined ? { profileTierFilter: profileTierFilter || 'All' } : {}),
            ...(sourceFilter !== undefined ? { sourceFilter: sourceFilter || 'All' } : {}),
            ...(stageFilter !== undefined ? { stageFilter: stageFilter || 'All' } : {}),
            ...(autoEnrollNewLeads !== undefined ? { autoEnrollNewLeads: Boolean(autoEnrollNewLeads) } : {})
          },
          include: WORKFLOW_INCLUDE
        });
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/nurturing/workflows/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/nurturing/workflows/:id', async (req, res) => {
    try {
      await prisma.crmNurturingWorkflow.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/nurturing/workflows/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/nurturing/workflows/:id/enroll', async (req, res) => {
    try {
      const { leadIds, enrollAllPossible } = req.body || {};
      const workflow = await prisma.crmNurturingWorkflow.findUnique({
        where: { id: req.params.id },
        include: { steps: { orderBy: { stepOrder: 'asc' } } }
      });
      if (!workflow) return res.status(404).json({ error: 'Workflow not found' });

      let targetLeads = [];
      if (enrollAllPossible) {
        const where = { stage: { notIn: ['Converted', 'Lost'] } };
        if (workflow.profileTierFilter && workflow.profileTierFilter !== 'All') {
          where.profileTier = workflow.profileTierFilter;
        }
        if (workflow.sourceFilter && workflow.sourceFilter !== 'All') {
          where.source = workflow.sourceFilter;
        }
        targetLeads = await prisma.crmLead.findMany({ where });
      } else if (Array.isArray(leadIds) && leadIds.length > 0) {
        targetLeads = await prisma.crmLead.findMany({
          where: { id: { in: leadIds.map(String) } }
        });
      }

      if (targetLeads.length === 0) {
        return res.status(400).json({ error: 'No eligible possible leads selected for enrollment' });
      }

      const firstStep = (workflow.steps || [])[0];
      let enrolledCount = 0;
      for (const lead of targetLeads) {
        if (lead.stage === 'Converted' || lead.stage === 'Lost') continue;
        await prisma.crmNurturingEnrollment.upsert({
          where: { workflowId_leadId: { workflowId: workflow.id, leadId: lead.id } },
          update: {
            status: 'Active',
            currentStepOrder: firstStep ? firstStep.stepOrder : 1,
            nextRunAt: new Date(),
            lastLog: 'Re-enrolled in workflow'
          },
          create: {
            workflowId: workflow.id,
            leadId: lead.id,
            status: 'Active',
            currentStepOrder: firstStep ? firstStep.stepOrder : 1,
            nextRunAt: new Date(),
            lastLog: 'Enrolled for nurturing'
          }
        });
        enrolledCount += 1;
      }

      const refreshed = await prisma.crmNurturingWorkflow.findUnique({
        where: { id: workflow.id },
        include: WORKFLOW_INCLUDE
      });
      res.status(201).json({ success: true, enrolledCount, workflow: refreshed });
    } catch (err) {
      console.error('POST /api/crm/nurturing/workflows/:id/enroll error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/nurturing/enrollments/:id/advance', async (req, res) => {
    try {
      const enr = await prisma.crmNurturingEnrollment.findUnique({ where: { id: req.params.id } });
      if (!enr) return res.status(404).json({ error: 'Enrollment not found' });
      const updated = await executeEnrollmentStep(prisma, enr, req.crmUser);
      res.json({ success: true, enrollment: updated });
    } catch (err) {
      console.error('POST /api/crm/nurturing/enrollments/:id/advance error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.post('/nurturing/workflows/:id/run-due', async (req, res) => {
    try {
      const { forceAll } = req.body || {};
      const where = {
        workflowId: req.params.id,
        status: 'Active',
        ...(!forceAll ? { nextRunAt: { lte: new Date() } } : {})
      };
      const items = await prisma.crmNurturingEnrollment.findMany({ where });
      if (items.length === 0) {
        return res.json({ success: true, processedCount: 0, message: 'No due steps right now.' });
      }
      let processedCount = 0;
      const errors = [];
      for (const item of items) {
        try {
          await executeEnrollmentStep(prisma, item, req.crmUser);
          processedCount += 1;
        } catch (err) {
          errors.push(err.message);
        }
      }
      const refreshed = await prisma.crmNurturingWorkflow.findUnique({
        where: { id: req.params.id },
        include: WORKFLOW_INCLUDE
      });
      res.json({ success: true, processedCount, errors, workflow: refreshed });
    } catch (err) {
      console.error('POST /api/crm/nurturing/workflows/:id/run-due error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.put('/nurturing/enrollments/:id', async (req, res) => {
    try {
      const { status, currentStepOrder } = req.body || {};
      const updated = await prisma.crmNurturingEnrollment.update({
        where: { id: req.params.id },
        data: {
          ...(status !== undefined ? { status } : {}),
          ...(currentStepOrder !== undefined ? { currentStepOrder: Number(currentStepOrder) } : {})
        },
        include: WORKFLOW_INCLUDE.enrollments.include
      });
      res.json(updated);
    } catch (err) {
      console.error('PUT /api/crm/nurturing/enrollments/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });

  router.delete('/nurturing/enrollments/:id', async (req, res) => {
    try {
      await prisma.crmNurturingEnrollment.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (err) {
      console.error('DELETE /api/crm/nurturing/enrollments/:id error:', err);
      res.status(500).json({ error: err.message });
    }
  });
}

module.exports = {
  attachNurturingRoutes,
  autoEnrollLeadInWorkflows,
  processDueNurturingSteps
};
