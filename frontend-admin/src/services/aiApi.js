import axiosClient from './axiosClient'

const aiApi = {
  async getChatFeedbackMetrics() {
    const response = await axiosClient.get('/ai/metrics')
    return response?.data ?? response
  }
}

export default aiApi
