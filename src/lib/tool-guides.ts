/** Search title and description plus a short explanation, for the tools people find through search. */
export type ToolGuide = { title: string; description: string; sections: readonly (readonly [heading: string, body: string])[] }

export const TOOL_GUIDES: Record<string, ToolGuide> = {
  'proportion-calculator': {
    title: 'Proportion Calculator: Solve for x With Steps',
    description: 'Solve a proportion such as 2/3 = 10/x. Leave any one of the four numbers empty to get x with the cross-multiplication steps, or check whether two ratios are equal.',
    sections: [
      ['How to solve a proportion', 'A proportion says two fractions are equal: a/b = c/d. Multiply across the equals sign to get a × d = b × c, then divide by the number next to x.'],
      ['Example', '3 notebooks cost 12. How much do 7 cost? Write 3/12 = 7/x. Cross-multiply to get 3 × x = 12 × 7 = 84, then divide by 3. x is 28.'],
      ['When to use it', 'Scaling a recipe, reading a map, converting units and finding a percentage (part/whole = x/100). It only works when both amounts grow at the same rate.'],
    ],
  },
  'ratio-calculator': {
    title: 'Ratio Calculator: Simplify, Scale and Share',
    description: 'Simplify a ratio of two or three numbers, see it as percentages, scale it to a new size, or share an amount by it.',
    sections: [
      ['How to simplify a ratio', 'Divide every number by the largest number that goes into all of them. For 12 : 18 that is 6, which gives 2 : 3.'],
      ['How to share an amount', 'Add up the parts, divide the amount by that total, then multiply by each part. For 500 in the ratio 2 : 3, there are 5 parts of 100, so the shares are 200 and 300.'],
      ['Missing one number?', 'If you know three numbers and need the fourth, use the proportion calculator. It solves a/b = c/x and shows the steps.'],
    ],
  },
  'paint-coverage': {
    title: 'Paint Calculator: How Much Paint Do I Need?',
    description: 'Work out how many cans of paint a room needs from its size, doors, windows and number of coats, in metric or US units.',
    sections: [
      ['How it is worked out', 'Wall area is (length + width) × 2 × height. Take off the doors and windows, multiply by the coats, and divide by the area that one liter or gallon covers.'],
      ['Example', 'A 5 × 4 m room with 2.5 m walls has 45 m² of wall. One door and two windows take off 5 m². Two coats over 40 m² at 10 m² per liter need 8 L, or 8.8 L with 10% spare: two 5 L cans.'],
      ['Getting closer', 'Use the coverage printed on your can. Bare plaster, rough walls and big color changes can need more paint or another coat.'],
    ],
  },
  'pdf-annotate': {
    title: 'Annotate PDF: Add Text, Highlights and Notes',
    description: 'Add text, highlights, shapes, drawings and notes to a PDF in your browser. No sign-up, and the file never leaves your device.',
    sections: [
      ['How to annotate a PDF', 'Open the PDF, choose a tool, then tap or drag on the page. Use Select to move, change or remove an item. Save PDF downloads a new copy and leaves your original alone.'],
      ['Is my file uploaded?', 'No. Your browser opens and saves the PDF on your device.'],
      ['Hiding private text', 'A shape drawn on top only covers text, and it can still be copied out. Use the PDF redaction tool to remove it.'],
    ],
  },
  'modulo-calculator': {
    title: 'Modulo Calculator: Negatives and Decimals',
    description: 'Find a mod n, including for negative and decimal numbers, and see why -17 % 5 is 3 in Python but -2 in JavaScript.',
    sections: [
      ['What modulo means', 'a mod n is what is left after taking away n as many whole times as it fits. 17 mod 5 is 2, because 5 fits three times and leaves 2.'],
      ['Why languages disagree', '-17 ÷ 5 is -3.4. Python and Excel round down to -4, which leaves 3. JavaScript, C and Java drop the decimals to get -3, which leaves -2.'],
      ['Matching Python in JavaScript', 'Use ((a % n) + n) % n. For -17 and 5 that is (-2 + 5) % 5, which is 3.'],
    ],
  },
  'resolution-calculator': {
    title: 'Resolution Calculator: PPI and Aspect Ratio',
    description: 'Enter a screen’s width, height and size to get its pixel density (PPI), megapixels and aspect ratio, with presets for Full HD, 4K, ultrawide and phones.',
    sections: [
      ['How PPI is worked out', 'Find the diagonal in pixels, √(width² + height²), and divide it by the screen size in inches. A 24-inch 1920 × 1080 screen has a diagonal of 2,203 pixels, which gives 91.8 PPI.'],
      ['What counts as sharp?', 'Many desktop monitors are around 90 to 110 PPI, while many phones are above 400. You sit further from a monitor, so it can look sharp at a lower number.'],
      ['Why “about 21:9”?', 'Screens are sold by a rounded shape. A 3440 × 1440 ultrawide is exactly 43:18, which is close to 21:9.'],
    ],
  },
  'circle-crop': {
    title: 'Circle Crop: Cut an Image Into a Circle',
    description: 'Drag a circle over your photo and save it as a PNG with a transparent background. Works on several images at once, without uploading them.',
    sections: [
      ['How to crop a photo to a circle', 'Choose an image, drag the circle to where you want it, set its size, then select “Crop to circle”. With several images, each one keeps its own circle.'],
      ['Why it saves as PNG', 'JPEG cannot store transparency, so its corners would be filled with a color. PNG keeps them clear, so the circle sits on any background.'],
    ],
  },
  'file-compare': {
    title: 'Compare Two Files and See Every Change',
    description: 'Compare two text, code or JSON files line by line, or find the first byte that differs in any other file. Both files stay on your device.',
    sections: [
      ['What you see', 'Text files show the lines that were added and removed, with the changed part marked. Images and other files show the first byte that differs.'],
      ['Files that look the same but are not', 'The usual cause is line endings (Windows or Unix) or an invisible byte order mark. The result tells you when that is the only difference.'],
    ],
  },
  'hex-viewer': {
    title: 'Hex Viewer: Read and Search a File’s Bytes',
    description: 'Open any file as hex and text, search for words or byte patterns, and jump to an offset. Large files open quickly and stay on your device.',
    sections: [
      ['How to read it', 'Each row starts with the position of its first byte, then shows the bytes in hex and the same bytes as text. A dot stands for a byte that has no printable character.'],
      ['Identify a file by its first bytes', 'PNG starts with 89 50 4E 47, JPEG with FF D8 FF, PDF with 25 50 44 46 and ZIP with 50 4B 03 04. DOCX and XLSX files are ZIP files too.'],
    ],
  },
}
