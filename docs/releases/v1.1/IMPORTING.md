# Bring your syllabus into Study Buddy Hub

1. Open **Subjects** and select a course or add your own. Choose **Import CSV or PDF** on the dashboard or within the course syllabus.
2. Choose a file or use **Basic CSV**, **Advanced CSV** or **Filled example**. The downloads include sample data. Replace the examples before importing.
3. Check the subject, topics, levels, warnings and assessments. Use **Map columns** to choose among duplicate names by column number. Choose **Ignore** only for unneeded columns. Changing the mapping rebuilds the preview.
4. Review each section. Filter by **Needs attention** to correct incomplete rows. Uncheck **Include** to leave something out. Selecting the two sections independently lets you import only one.
5. **Import rows** adds the selected new work. Check the syllabus and the Components panel under Papers. Keep your original until you have verified the saved results.

![Reviewing four example Mathematics outcomes before saving them](../../qa/import-v1-1.png)

## CSV formats

Save as UTF-8. Use commas, tabs, pipes or semicolons. Quote fields containing a separator or line break and double any embedded quote. Use up to 5 MB, 10,000 records plus a header, 100 columns and 350,000 cells. These limits bound browser memory. Split larger files by topic.

```csv
Main Topic,Subtopic,Learning Outcome
Algebra,Graphs,"Compare linear, quadratic and cubic graphs"
Statistics,,Explain the median
```

Repeat the main topic and optional subtopic for each outcome. Chapter, Unit and Module can stand for Main Topic. Objective and Description can stand for Learning Outcome. You can add Subject, Exam Board, Qualification, Level, Topic Number and Outcome Number. Source metadata is for checking and export. A level on an outcome is kept with it. Your subject identity stays unchanged.

Assessment records can share rows with unrelated outcomes. Use Component Name, Paper Code, Duration (min), Total Marks and Weighting (%). Name and positive marks are required. Minutes must be whole numbers from 1 to 1,440. A weight of 25 or 25% means 25 percent. Partial weights are never rescaled. Fix conflicts with an existing paper code or exclude the conflicting row.

## PDF and conversion

Select a searchable PDF up to 15 MB and 120 pages. Headings, numbered lists, bullets and some assessment layouts are interpreted locally. Review page references, formulas, multicolumn order, missing sections and ambiguous weights. Use **Source pages and manual entry** for additional outcomes. Scans need OCR elsewhere. Unlock protected files only with permission.

For a different layout choose **Convert a document with an external AI assistant** and copy the basic or advanced prompt. Check the service's privacy terms, remove sensitive information and verify every row. Study Buddy Hub does not send files to that assistant. The reviewed CSV is a private plaintext download. Formula-like cells receive a protective apostrophe.

Keep the final **Study Buddy protected fields v1** column when a reviewed download contains protected expressions. On reimport it identifies the protective apostrophes to remove. A literal apostrophe in a normal sheet stays part of your work. Check the preview if another spreadsheet program has changed the file.

## Interrupted saves

Stay online. Records are added in batches of up to 150. An interruption can leave completed batches saved. Check refreshed counts and retry the remaining rows. After reopening, select the same file, target and corrections again. Exact matching outcomes under the same hierarchy, codes and level are skipped. Existing notes and ratings are retained. Older JSON backups use the separate Settings transfer tool.
