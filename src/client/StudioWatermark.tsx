import './studio-watermark.css';

export function StudioWatermark(){
  return <div className="studio-watermark" tabIndex={0} role="img" aria-label="Made by ChaosLume Studio">
    <svg className="studio-watermark-spark" viewBox="0 0 20 24" aria-hidden="true" focusable="false"><path d="m9 1 2.2 6.8L18 10l-6.8 2.2L9 19l-2.2-6.8L0 10l6.8-2.2Z"/><path className="studio-watermark-spark-small" d="m16 16 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"/></svg>
    <span className="studio-watermark-reveal" aria-hidden="true"><span className="studio-watermark-wordmark">
    <span className="studio-watermark-caption">made by</span>{' '}
    <span className="studio-watermark-name"><span className="studio-watermark-chaos">chaos</span><span className="studio-watermark-lume">lume</span>{' '}<span className="studio-watermark-studio">studio</span></span>
    </span></span>
  </div>;
}
