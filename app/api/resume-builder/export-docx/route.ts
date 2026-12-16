import { NextResponse } from 'next/server';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import { requireAuthOr401 } from '@/lib/authServer';
import { FONT_OPTIONS } from '@/lib/resumeBuilderUtils';
import { ResumeBuilderData, ResumeBuilderDesign } from '@/lib/userToolsStore';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const { errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const resume: ResumeBuilderData = body?.resume;
    const design: ResumeBuilderDesign = body?.design;

    if (!resume || !resume.fullName) {
      return NextResponse.json({ error: 'Valid resume data with fullName required' }, { status: 400 });
    }

    const fontCfg = FONT_OPTIONS.find((f) => f.id === design?.fontId) || FONT_OPTIONS[0];
    const docxFont = fontCfg.docxFont;
    const accentHex = (design?.accentColor || '#4f46e5').replace('#', '').toUpperCase();
    const centered =
      design?.templateId === 'editorial-serif' || design?.templateId === 'classic-ats';

    const children: Paragraph[] = [];

    // Header Name
    children.push(
      new Paragraph({
        alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT,
        spacing: { after: 60 },
        children: [
          new TextRun({
            text: resume.fullName,
            bold: true,
            size: 34,
            font: docxFont,
            color: '0F172A',
          }),
        ],
      })
    );

    if (resume.headline) {
      children.push(
        new Paragraph({
          alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: resume.headline,
              bold: true,
              size: 22,
              font: docxFont,
              color: accentHex,
            }),
          ],
        })
      );
    }

    const contacts = [
      resume.email,
      resume.phone,
      resume.location,
      resume.linkedin,
      resume.github,
      resume.website,
    ]
      .filter(Boolean)
      .join('  •  ');

    if (contacts) {
      children.push(
        new Paragraph({
          alignment: centered ? AlignmentType.CENTER : AlignmentType.LEFT,
          spacing: { after: 180 },
          border: {
            bottom: { color: accentHex, space: 6, style: BorderStyle.SINGLE, size: 12 },
          },
          children: [
            new TextRun({
              text: contacts,
              size: 19,
              font: docxFont,
              color: '475569',
            }),
          ],
        })
      );
    }

    const addSectionHeading = (label: string) => {
      children.push(
        new Paragraph({
          spacing: { before: 180, after: 80 },
          border: {
            bottom: { color: 'CBD5E1', space: 3, style: BorderStyle.SINGLE, size: 6 },
          },
          children: [
            new TextRun({
              text: label.toUpperCase(),
              bold: true,
              size: 21,
              font: docxFont,
              color: accentHex,
            }),
          ],
        })
      );
    };

    const order = design?.sectionOrder || [
      'summary',
      'experience',
      'skills',
      'projects',
      'education',
      'certifications',
    ];

    const hidden = new Set(design?.hiddenSections || []);
    for (const sec of order) {
      if (hidden.has(sec)) continue;
      if (sec === 'summary' && resume.summary.trim()) {
        addSectionHeading('Professional Summary');
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: resume.summary.trim(),
                size: 20,
                font: docxFont,
                color: '1E293B',
              }),
            ],
          })
        );
      }

      if (sec === 'skills' && resume.skills.length > 0) {
        addSectionHeading('Technical Skills');
        children.push(
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: resume.skills.join('  •  '),
                size: 20,
                font: docxFont,
                color: '1E293B',
              }),
            ],
          })
        );
      }

      if (sec === 'experience' && resume.experience.length > 0) {
        addSectionHeading('Work Experience');
        for (const exp of resume.experience) {
          const dateLabel = exp.current
            ? `${exp.startDate} – Present`
            : [exp.startDate, exp.endDate].filter(Boolean).join(' – ');

          children.push(
            new Paragraph({
              spacing: { before: 80, after: 40 },
              children: [
                new TextRun({
                  text: `${exp.role} — ${exp.company}`,
                  bold: true,
                  size: 21,
                  font: docxFont,
                  color: '0F172A',
                }),
                dateLabel
                  ? new TextRun({
                      text: `   (${dateLabel})`,
                      size: 19,
                      font: docxFont,
                      color: '64748B',
                    })
                  : new TextRun({ text: '' }),
              ],
            })
          );

          if (exp.location) {
            children.push(
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: exp.location,
                    italics: true,
                    size: 19,
                    font: docxFont,
                    color: '64748B',
                  }),
                ],
              })
            );
          }

          for (const b of exp.bullets.filter((t) => t.trim())) {
            children.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: b.trim(),
                    size: 20,
                    font: docxFont,
                    color: '1E293B',
                  }),
                ],
              })
            );
          }
        }
      }

      if (sec === 'projects' && resume.projects.length > 0) {
        addSectionHeading('Projects');
        for (const proj of resume.projects) {
          children.push(
            new Paragraph({
              spacing: { before: 80, after: 40 },
              children: [
                new TextRun({
                  text: proj.techStack ? `${proj.name} (${proj.techStack})` : proj.name,
                  bold: true,
                  size: 20,
                  font: docxFont,
                  color: '0F172A',
                }),
              ],
            })
          );
          for (const b of proj.bullets.filter((t) => t.trim())) {
            children.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: b.trim(),
                    size: 20,
                    font: docxFont,
                    color: '1E293B',
                  }),
                ],
              })
            );
          }
        }
      }

      if (sec === 'education' && resume.education.length > 0) {
        addSectionHeading('Education');
        for (const edu of resume.education) {
          const deg = [edu.degree, edu.field].filter(Boolean).join(' in ');
          children.push(
            new Paragraph({
              spacing: { after: 60 },
              children: [
                new TextRun({
                  text: `${deg || 'Degree'} — ${edu.institution}`,
                  bold: true,
                  size: 20,
                  font: docxFont,
                  color: '0F172A',
                }),
                edu.year
                  ? new TextRun({
                      text: `  (${edu.year})`,
                      size: 19,
                      font: docxFont,
                      color: '64748B',
                    })
                  : new TextRun({ text: '' }),
              ],
            })
          );
        }
      }

      if (sec === 'certifications' && resume.certifications.length > 0) {
        addSectionHeading('Certifications');
        for (const cert of resume.certifications.filter((c) => c.trim())) {
          children.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 40 },
              children: [
                new TextRun({
                  text: cert.trim(),
                  size: 20,
                  font: docxFont,
                  color: '1E293B',
                }),
              ],
            })
          );
        }
      }
    }

    const doc = new Document({
      sections: [
        {
          properties: {
            page: {
              margin: { top: 720, right: 720, bottom: 720, left: 720 },
            },
          },
          children,
        },
      ],
    });

    const buffer = await Packer.toBuffer(doc);
    const safeName = resume.fullName.replace(/[^a-z0-9]+/gi, '_');

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${safeName}_Resume.docx"`,
      },
    });
  } catch (err: any) {
    console.error('[resume-builder/export-docx] error:', err);
    return NextResponse.json({ error: err.message || 'DOCX export failed' }, { status: 500 });
  }
}
