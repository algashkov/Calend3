export interface FigmaNode {
  type: string;
  name: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fills?: any[];
  children?: FigmaNode[];
  characters?: string;
  fontSize?: number;
  textAlignHorizontal?: string;
  textAlignVertical?: string;
}

export function generateFigmaScript(data: any[]) {
  return `
async function runCalendarGeneration() {
  const data = ${JSON.stringify(data)};
  const FRAME_WIDTH = 1250;
  const FRAME_HEIGHT = 1960;
  const BOTTOM_MARGIN = 120;

  const monthMap = {
    'January': 'Января', 'February': 'Февраля', 'March': 'Марта', 'April': 'Апреля',
    'May': 'Мая', 'June': 'Июня', 'July': 'Июля', 'August': 'Августа',
    'September': 'Сентября', 'October': 'Октября', 'November': 'Ноября', 'December': 'Декабря'
  };

  try {
    // Keep the plugin alive during async operations without showing a window
    if (typeof figma !== 'undefined' && figma.showUI) {
      figma.showUI('<script>window.onmessage = () => {}</script>', { visible: false });
    }
    
    console.log("🚀 Starting Calendar Generation...");
    
    const months = [...new Set(data.map(d => d.month))];
    let currentX = 0;

    const createdNodes = [];
    for (const month of months) {
      const monthData = data.filter(d => d.month === month);
      
      const section = figma.createFrame();
      section.name = month;
      section.x = currentX;
      section.y = 0;
      section.fills = [{ type: 'SOLID', color: { r: 0.95, g: 0.95, b: 0.95 } }];
      section.cornerRadius = 12;
      createdNodes.push(section);
      
      let dayX = 40;
      let dayY = 40;
      const itemsPerRow = 7;
      
      for (let i = 0; i < monthData.length; i++) {
        const day = monthData[i];
        const frame = figma.createFrame();
        frame.name = day.date + " " + day.month;
        frame.resize(FRAME_WIDTH, FRAME_HEIGHT);
        frame.x = dayX;
        frame.y = dayY;
        section.appendChild(frame);

        // Add Image (Illustration)
        if (day.imageUrl) {
          try {
            const image = await figma.createImageAsync(day.imageUrl);
            const rect = figma.createRectangle();
            rect.name = "Illustration";
            rect.resize(FRAME_WIDTH, FRAME_HEIGHT);
            rect.fills = [{
              type: 'IMAGE',
              imageHash: image.hash,
              scaleMode: 'FILL'
            }];
            frame.appendChild(rect);
          } catch (e) {
            console.warn("Failed to load image for " + day.date, e);
          }
        }

        // Add Text (Phrase)
        if (day.typographyPlan) {
          const plan = day.typographyPlan;
          const container = figma.createFrame();
          container.name = "Slogan Container";
          container.resize(FRAME_WIDTH - 40, FRAME_HEIGHT * 0.5);
          container.x = 20;
          container.y = (FRAME_HEIGHT - container.height) / 2;
          container.fills = [];
          frame.appendChild(container);

          let currentY = 0;
          const spacing = 4;

          for (const part of plan.parts) {
            const text = figma.createText();
            const isAccent = part.type === 'accent';
            const isSmall = part.type === 'small';
            
            text.characters = isAccent || isSmall ? part.text.toUpperCase() : part.text;
            text.fontSize = isAccent ? 120 : (isSmall ? 40 : 60);
            text.letterSpacing = isSmall ? { value: 20, unit: 'PERCENT' } : { value: -2, unit: 'PERCENT' };
            
            text.resize(container.width, text.height);
            text.textAlignHorizontal = plan.alignment.toUpperCase();
            text.y = currentY;
            
            text.effects = [{
              type: "DROP_SHADOW",
              color: { r: 1, g: 1, b: 1, a: 0.8 },
              offset: { x: 0, y: 0 },
              radius: 4,
              visible: true,
              blendMode: "NORMAL"
            }];
            
            container.appendChild(text);
            currentY += text.height + spacing;
          }

          const totalHeight = currentY - spacing;
          const offset = (container.height - totalHeight) / 2;
          container.children.forEach(child => child.y += offset);

        } else {
          const phraseText = figma.createText();
          phraseText.characters = day.phrase || "";
          phraseText.fontSize = 80;
          phraseText.resize(FRAME_WIDTH - 100, 400);
          phraseText.textAlignHorizontal = "CENTER";
          phraseText.textAlignVertical = "CENTER";
          phraseText.x = 50;
          phraseText.y = (FRAME_HEIGHT - 400) / 2;
          
          phraseText.effects = [{
            type: "DROP_SHADOW",
            color: { r: 1, g: 1, b: 1, a: 0.8 },
            offset: { x: 0, y: 0 },
            radius: 4,
            visible: true,
            blendMode: "NORMAL"
          }];
          frame.appendChild(phraseText);
        }

        // Add Text (Date)
        const dateText = figma.createText();
        const russianMonth = monthMap[day.month] || day.month;
        dateText.characters = day.date + " " + russianMonth;
        dateText.fontSize = 48;
        dateText.textAlignHorizontal = "CENTER";
        dateText.resize(FRAME_WIDTH, 60);
        dateText.x = 0;
        dateText.y = FRAME_HEIGHT - BOTTOM_MARGIN - 60;
        
        dateText.effects = [{
          type: "DROP_SHADOW",
          color: { r: 1, g: 1, b: 1, a: 0.8 },
          offset: { x: 0, y: 0 },
          radius: 4,
          visible: true,
          blendMode: "NORMAL"
        }];
        frame.appendChild(dateText);

        dayX += FRAME_WIDTH + 40;
        if ((i + 1) % itemsPerRow === 0) {
          dayX = 40;
          dayY += FRAME_HEIGHT + 40;
        }
      }
      
      const sectionWidth = Math.min(monthData.length, itemsPerRow) * (FRAME_WIDTH + 40) + 40;
      const sectionHeight = Math.ceil(monthData.length / itemsPerRow) * (FRAME_HEIGHT + 40) + 40;
      section.resize(sectionWidth, sectionHeight);
      currentX += sectionWidth + 200;
    }
    
    if (createdNodes.length > 0) {
      figma.viewport.scrollAndZoomIntoView(createdNodes);
    }
    if (typeof figma !== 'undefined' && figma.closePlugin) {
      figma.closePlugin("✅ Calendar Generated Successfully!");
    }
  } catch (err) {
    console.error("Generation Error:", err);
    if (typeof figma !== 'undefined' && figma.closePlugin) {
      figma.closePlugin("❌ Error: " + err.message);
    }
  }
}

runCalendarGeneration();
  `;
}
