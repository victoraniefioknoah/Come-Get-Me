const MAX_POST_IMAGES = 5;

function getPostImageFileNames(post) {
  const imageFileNames = Array.isArray(post && post.imageFileNames)
    ? post.imageFileNames.filter((fileName) => typeof fileName === 'string' && fileName)
    : [];
  if (imageFileNames.length) return imageFileNames;
  return post && typeof post.imageFileName === 'string' && post.imageFileName
    ? [post.imageFileName]
    : [];
}

function getPostImageFileName(post, imageIndexValue) {
  const imageFileNames = getPostImageFileNames(post);
  const imageIndex = imageIndexValue === undefined ? 0 : Number(imageIndexValue);
  return Number.isSafeInteger(imageIndex) && imageIndex >= 0
    ? imageFileNames[imageIndex] || ''
    : '';
}

function getUploadedPostImages(req) {
  const files = req && req.files;
  const images = files && Array.isArray(files.images) ? files.images : [];
  const legacyImage = files && Array.isArray(files.image) ? files.image : [];
  const singleImage = req && req.file ? [req.file] : [];
  return [...images, ...legacyImage, ...singleImage];
}

module.exports = {
  getPostImageFileName,
  getPostImageFileNames,
  getUploadedPostImages,
  MAX_POST_IMAGES,
};
